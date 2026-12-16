import { and, asc, desc, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import type { AssetSymbol } from '../config/assets.js';
import type { DbOrTx } from '../db/client.js';
import { offramps, type NewOfframp, type Offramp } from '../db/schema.js';

/** `asset` is only ever written from validated AssetSymbol values, so rows are narrowed here once. */
export type OfframpRecord = Omit<Offramp, 'asset' | 'fiatCurrency'> & {
  asset: AssetSymbol;
  fiatCurrency: 'NGN' | 'USD';
};

const asRecord = (row: Offramp): OfframpRecord => row as OfframpRecord;

type OpenStatus = Extract<Offramp['status'], 'pending' | 'processing'>;
const OPEN_STATUSES: OpenStatus[] = ['pending', 'processing'];

export const insertOfframp = async (
  db: DbOrTx,
  values: Omit<NewOfframp, 'asset'> & { asset: AssetSymbol },
): Promise<OfframpRecord> => {
  const [row] = await db.insert(offramps).values(values).returning();
  if (!row) throw new Error('Offramp insert returned no row');
  return asRecord(row);
};

export const findOfframpById = async (db: DbOrTx, id: string): Promise<OfframpRecord | undefined> => {
  const [row] = await db.select().from(offramps).where(eq(offramps.id, id)).limit(1);
  return row && asRecord(row);
};

export const findOfframpByAnchorTransferId = async (
  db: DbOrTx,
  anchorTransferId: string,
): Promise<OfframpRecord | undefined> => {
  const [row] = await db
    .select()
    .from(offramps)
    .where(eq(offramps.anchorTransferId, anchorTransferId))
    .limit(1);
  return row && asRecord(row);
};

export const findOfframpByReference = async (
  db: DbOrTx,
  reference: string,
): Promise<OfframpRecord | undefined> => {
  const [row] = await db.select().from(offramps).where(eq(offramps.reference, reference)).limit(1);
  return row && asRecord(row);
};

export const listOfframpsForUser = async (
  db: DbOrTx,
  userId: string,
  options: { limit: number; before?: Date | undefined },
): Promise<OfframpRecord[]> => {
  const mine = eq(offramps.userId, userId);
  const rows = await db
    .select()
    .from(offramps)
    .where(options.before ? and(mine, lt(offramps.createdAt, options.before)) : mine)
    .orderBy(desc(offramps.createdAt))
    .limit(options.limit);
  return rows.map(asRecord);
};

export const listOpenOfframps = async (db: DbOrTx, limit: number): Promise<OfframpRecord[]> => {
  const rows = await db
    .select()
    .from(offramps)
    .where(inArray(offramps.status, OPEN_STATUSES))
    .orderBy(asc(offramps.createdAt))
    .limit(limit);
  return rows.map(asRecord);
};

export const recordSubmitAttempt = async (db: DbOrTx, id: string): Promise<void> => {
  await db
    .update(offramps)
    .set({ submitAttempts: sql`${offramps.submitAttempts} + 1`, lastAttemptAt: new Date() })
    .where(and(eq(offramps.id, id), eq(offramps.status, 'pending')));
};

/** pending → processing once Anchor has the transfer; a no-op if another path got there first. */
export const markOfframpSubmitted = async (
  db: DbOrTx,
  id: string,
  transfer: { anchorTransferId: string; providerStatus: string },
): Promise<OfframpRecord | undefined> => {
  const [row] = await db
    .update(offramps)
    .set({ ...transfer, status: 'processing', lastCheckedAt: new Date() })
    .where(and(eq(offramps.id, id), eq(offramps.status, 'pending'), isNull(offramps.anchorTransferId)))
    .returning();
  return row && asRecord(row);
};

export const recordProviderStatus = async (db: DbOrTx, id: string, providerStatus: string): Promise<void> => {
  await db.update(offramps).set({ providerStatus, lastCheckedAt: new Date() }).where(eq(offramps.id, id));
};

/**
 * Conditional status change used for every final transition, so the API request, the worker and
 * the webhook can race without double-settling: only the caller whose update matches wins.
 */
export const transitionOfframp = async (
  db: DbOrTx,
  id: string,
  from: Offramp['status'][],
  to: {
    status: Offramp['status'];
    providerStatus?: string | null;
    failureReason?: string | null;
    completedAt?: Date;
  },
): Promise<OfframpRecord | undefined> => {
  const [row] = await db
    .update(offramps)
    .set({ ...to, lastCheckedAt: new Date() })
    .where(and(eq(offramps.id, id), inArray(offramps.status, from)))
    .returning();
  return row && asRecord(row);
};
