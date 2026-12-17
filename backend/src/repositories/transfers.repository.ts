import { and, asc, desc, eq, isNull, lt, ne, or } from 'drizzle-orm';
import type { AssetSymbol } from '../config/assets.js';
import type { DbOrTx } from '../db/client.js';
import { transfers, type Transfer } from '../db/schema.js';

/** `asset` is only ever written from validated AssetSymbol values, so rows are narrowed here once. */
export type TransferRecord = Omit<Transfer, 'asset'> & { asset: AssetSymbol };
export type NewTransfer = Omit<typeof transfers.$inferInsert, 'asset'> & { asset: AssetSymbol };

const asRecord = (transfer: Transfer): TransferRecord => transfer as TransferRecord;

export const insertTransfer = async (db: DbOrTx, values: NewTransfer): Promise<TransferRecord> => {
  const [transfer] = await db.insert(transfers).values(values).returning();
  if (!transfer) throw new Error('Transfer insert returned no row');
  return asRecord(transfer);
};

export const findTransferById = async (db: DbOrTx, id: string): Promise<TransferRecord | undefined> => {
  const [transfer] = await db.select().from(transfers).where(eq(transfers.id, id)).limit(1);
  return transfer && asRecord(transfer);
};

/** A pending or succeeded transfer for this payment hash; failed attempts are ignored so they can be retried. */
export const findActiveTransferByPaymentHash = async (
  db: DbOrTx,
  paymentHash: string,
): Promise<TransferRecord | undefined> => {
  const [transfer] = await db
    .select()
    .from(transfers)
    .where(and(eq(transfers.fiberPaymentHash, paymentHash), ne(transfers.status, 'failed')))
    .limit(1);
  return transfer && asRecord(transfer);
};

export const listTransfersForUser = async (
  db: DbOrTx,
  userId: string,
  options: { limit: number; before?: Date },
): Promise<TransferRecord[]> => {
  const involved = or(eq(transfers.senderUserId, userId), eq(transfers.recipientUserId, userId));
  const rows = await db
    .select()
    .from(transfers)
    .where(options.before ? and(involved, lt(transfers.createdAt, options.before)) : involved)
    .orderBy(desc(transfers.createdAt))
    .limit(options.limit);
  return rows.map(asRecord);
};

export const listPendingExternalTransfers = async (db: DbOrTx, limit: number): Promise<TransferRecord[]> => {
  const rows = await db
    .select()
    .from(transfers)
    .where(and(eq(transfers.status, 'pending'), eq(transfers.kind, 'external')))
    .orderBy(asc(transfers.createdAt))
    .limit(limit);
  return rows.map(asRecord);
};

export const setTransferPaymentHash = async (
  db: DbOrTx,
  id: string,
  paymentHash: string,
): Promise<boolean> => {
  const rows = await db
    .update(transfers)
    .set({ fiberPaymentHash: paymentHash })
    .where(and(eq(transfers.id, id), isNull(transfers.fiberPaymentHash)))
    .returning({ id: transfers.id });
  return rows.length > 0;
};

/** Conditional pending → succeeded; returns undefined if the transfer was already finalized. */
export const markTransferSucceeded = async (
  db: DbOrTx,
  id: string,
  fee: bigint,
): Promise<TransferRecord | undefined> => {
  const [transfer] = await db
    .update(transfers)
    .set({ status: 'succeeded', fee })
    .where(and(eq(transfers.id, id), eq(transfers.status, 'pending')))
    .returning();
  return transfer && asRecord(transfer);
};

/** Conditional pending → failed; returns undefined if the transfer was already finalized. */
export const markTransferFailed = async (
  db: DbOrTx,
  id: string,
  reason: string,
): Promise<TransferRecord | undefined> => {
  const [transfer] = await db
    .update(transfers)
    .set({ status: 'failed', failureReason: reason })
    .where(and(eq(transfers.id, id), eq(transfers.status, 'pending')))
    .returning();
  return transfer && asRecord(transfer);
};

export const listPendingOnchainTransfers = async (db: DbOrTx, limit: number): Promise<TransferRecord[]> => {
  const rows = await db
    .select()
    .from(transfers)
    .where(and(eq(transfers.status, 'pending'), eq(transfers.kind, 'onchain')))
    .orderBy(asc(transfers.createdAt))
    .limit(limit);
  return rows.map(asRecord);
};
