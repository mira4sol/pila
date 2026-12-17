import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import type { AssetSymbol } from '../config/assets.js';
import type { DbOrTx } from '../db/client.js';
import { l1DepositAddresses, l1Deposits, type L1Deposit, type L1DepositAddress } from '../db/schema.js';

/** `asset` is only ever written from validated AssetSymbol values, so rows are narrowed here once. */
export type L1DepositRecord = Omit<L1Deposit, 'asset'> & { asset: AssetSymbol };
export type NewL1Deposit = Omit<typeof l1Deposits.$inferInsert, 'asset'> & { asset: AssetSymbol };

const asRecord = (deposit: L1Deposit): L1DepositRecord => deposit as L1DepositRecord;

export const findDepositAddressByUser = async (
  db: DbOrTx,
  userId: string,
): Promise<L1DepositAddress | undefined> => {
  const [row] = await db
    .select()
    .from(l1DepositAddresses)
    .where(eq(l1DepositAddresses.userId, userId))
    .limit(1);
  return row;
};

export const findDepositAddressByLockArgs = async (
  db: DbOrTx,
  lockArgs: string,
): Promise<L1DepositAddress | undefined> => {
  const [row] = await db
    .select()
    .from(l1DepositAddresses)
    .where(eq(l1DepositAddresses.lockArgs, lockArgs.toLowerCase()))
    .limit(1);
  return row;
};

/** Inserts the user's address, or returns the one a concurrent request stored first. */
export const insertDepositAddress = async (
  db: DbOrTx,
  values: { userId: string; address: string; lockArgs: string },
): Promise<L1DepositAddress> => {
  const [row] = await db
    .insert(l1DepositAddresses)
    .values({ ...values, lockArgs: values.lockArgs.toLowerCase() })
    .onConflictDoNothing({ target: l1DepositAddresses.userId })
    .returning();
  const stored = row ?? (await findDepositAddressByUser(db, values.userId));
  if (!stored) throw new Error('Deposit address insert returned no row');
  return stored;
};

/** The user opened their deposit address: keeps it on the fast scan for the watch window. */
export const touchDepositAddressWatch = async (db: DbOrTx, id: string): Promise<void> => {
  await db.update(l1DepositAddresses).set({ watchedAt: new Date() }).where(eq(l1DepositAddresses.id, id));
};

export const markDepositAddressScanned = async (db: DbOrTx, id: string): Promise<void> => {
  await db.update(l1DepositAddresses).set({ scannedAt: new Date() }).where(eq(l1DepositAddresses.id, id));
};

/** Users with a deposit still moving: pending confirmations, or credited but not yet swept. */
const usersWithDepositsInFlight = (db: DbOrTx) =>
  db
    .select({ userId: l1Deposits.userId })
    .from(l1Deposits)
    .where(or(eq(l1Deposits.status, 'pending'), and(eq(l1Deposits.status, 'credited'), isNull(l1Deposits.sweptAt))));

/** Addresses scanned on every poll: opened since `watchedSince`, or with a deposit in flight. */
export const listHotDepositAddresses = async (db: DbOrTx, watchedSince: Date): Promise<L1DepositAddress[]> =>
  db
    .select()
    .from(l1DepositAddresses)
    .where(
      or(
        gte(l1DepositAddresses.watchedAt, watchedSince),
        inArray(l1DepositAddresses.userId, usersWithDepositsInFlight(db)),
      ),
    );

/** Up to `limit` addresses not scanned since `scannedBefore`, never-scanned and oldest first. */
export const listIdleDepositAddressesDue = async (
  db: DbOrTx,
  options: { scannedBefore: Date; limit: number },
): Promise<L1DepositAddress[]> =>
  db
    .select()
    .from(l1DepositAddresses)
    .where(or(isNull(l1DepositAddresses.scannedAt), lt(l1DepositAddresses.scannedAt, options.scannedBefore)))
    .orderBy(sql`${l1DepositAddresses.scannedAt} asc nulls first`, asc(l1DepositAddresses.createdAt))
    .limit(options.limit);

export const countIdleDepositAddressesDue = async (db: DbOrTx, scannedBefore: Date): Promise<number> => {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(l1DepositAddresses)
    .where(or(isNull(l1DepositAddresses.scannedAt), lt(l1DepositAddresses.scannedAt, scannedBefore)));
  return row?.count ?? 0;
};

/** Records a cell seen at a deposit address; a cell already recorded is left as it is. */
export const insertL1DepositIfAbsent = async (db: DbOrTx, values: NewL1Deposit): Promise<void> => {
  await db
    .insert(l1Deposits)
    .values(values)
    .onConflictDoNothing({ target: [l1Deposits.txHash, l1Deposits.outputIndex] });
};

export const findL1DepositByOutPoint = async (
  db: DbOrTx,
  txHash: string,
  outputIndex: number,
): Promise<L1DepositRecord | undefined> => {
  const [row] = await db
    .select()
    .from(l1Deposits)
    .where(and(eq(l1Deposits.txHash, txHash), eq(l1Deposits.outputIndex, outputIndex)))
    .limit(1);
  return row && asRecord(row);
};

export const findL1DepositForUser = async (
  db: DbOrTx,
  id: string,
  userId: string,
): Promise<L1DepositRecord | undefined> => {
  const [row] = await db
    .select()
    .from(l1Deposits)
    .where(and(eq(l1Deposits.id, id), eq(l1Deposits.userId, userId)))
    .limit(1);
  return row && asRecord(row);
};

export const listL1DepositsForUser = async (
  db: DbOrTx,
  userId: string,
  options: { limit: number; before?: Date },
): Promise<L1DepositRecord[]> => {
  const owned = eq(l1Deposits.userId, userId);
  const rows = await db
    .select()
    .from(l1Deposits)
    .where(options.before ? and(owned, lt(l1Deposits.createdAt, options.before)) : owned)
    .orderBy(desc(l1Deposits.createdAt))
    .limit(options.limit);
  return rows.map(asRecord);
};

/** Conditional pending → credited; false when another sweep already credited it. */
export const markL1DepositCredited = async (db: DbOrTx, id: string): Promise<L1DepositRecord | undefined> => {
  const [row] = await db
    .update(l1Deposits)
    .set({ status: 'credited', creditedAt: new Date() })
    .where(and(eq(l1Deposits.id, id), eq(l1Deposits.status, 'pending')))
    .returning();
  return row && asRecord(row);
};

/** Credited deposits whose sweep has been broadcast but is not yet known to be committed. */
export const listSweepsInFlight = async (db: DbOrTx): Promise<L1DepositRecord[]> => {
  const rows = await db
    .select()
    .from(l1Deposits)
    .where(and(isNotNull(l1Deposits.sweepTxHash), isNull(l1Deposits.sweptAt)));
  return rows.map(asRecord);
};

export const setSweepTx = async (db: DbOrTx, ids: string[], sweepTxHash: string): Promise<void> => {
  for (const id of ids) {
    await db
      .update(l1Deposits)
      .set({ sweepTxHash, sweepSentAt: new Date() })
      .where(and(eq(l1Deposits.id, id), isNull(l1Deposits.sweepTxHash)));
  }
};

export const markSwept = async (db: DbOrTx, sweepTxHash: string): Promise<void> => {
  await db
    .update(l1Deposits)
    .set({ sweptAt: new Date() })
    .where(and(eq(l1Deposits.sweepTxHash, sweepTxHash), isNull(l1Deposits.sweptAt)));
};

/** A sweep that never made it on chain: its cells are swept again on the next pass. */
export const clearSweepTx = async (db: DbOrTx, sweepTxHash: string): Promise<void> => {
  await db
    .update(l1Deposits)
    .set({ sweepTxHash: null, sweepSentAt: null })
    .where(and(eq(l1Deposits.sweepTxHash, sweepTxHash), isNull(l1Deposits.sweptAt)));
};

/** Credited deposits not yet swept: still sitting at users' deposit addresses. */
export const listUnsweptCredited = async (db: DbOrTx): Promise<L1DepositRecord[]> => {
  const rows = await db
    .select()
    .from(l1Deposits)
    .where(and(eq(l1Deposits.status, 'credited'), isNull(l1Deposits.sweptAt)));
  return rows.map(asRecord);
};
