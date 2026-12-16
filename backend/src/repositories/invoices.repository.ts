import { and, asc, desc, eq, lt } from 'drizzle-orm';
import type { AssetSymbol } from '../config/assets.js';
import type { DbOrTx } from '../db/client.js';
import { invoices, type Invoice } from '../db/schema.js';

/** `asset` is only ever written from validated AssetSymbol values, so rows are narrowed here once. */
export type InvoiceRecord = Omit<Invoice, 'asset'> & { asset: AssetSymbol };
export type NewInvoice = Omit<typeof invoices.$inferInsert, 'asset'> & { asset: AssetSymbol };

const asRecord = (invoice: Invoice): InvoiceRecord => invoice as InvoiceRecord;

export const insertInvoice = async (db: DbOrTx, values: NewInvoice): Promise<InvoiceRecord> => {
  const [invoice] = await db.insert(invoices).values(values).returning();
  if (!invoice) throw new Error('Invoice insert returned no row');
  return asRecord(invoice);
};

export const findInvoiceForUser = async (
  db: DbOrTx,
  id: string,
  userId: string,
): Promise<InvoiceRecord | undefined> => {
  const [invoice] = await db
    .select()
    .from(invoices)
    .where(and(eq(invoices.id, id), eq(invoices.userId, userId)))
    .limit(1);
  return invoice && asRecord(invoice);
};

export const listInvoicesForUser = async (
  db: DbOrTx,
  userId: string,
  options: { limit: number; before?: Date },
): Promise<InvoiceRecord[]> => {
  const owned = eq(invoices.userId, userId);
  const rows = await db
    .select()
    .from(invoices)
    .where(options.before ? and(owned, lt(invoices.createdAt, options.before)) : owned)
    .orderBy(desc(invoices.createdAt))
    .limit(options.limit);
  return rows.map(asRecord);
};

export const findInvoiceByShortId = async (
  db: DbOrTx,
  shortId: string,
): Promise<InvoiceRecord | undefined> => {
  const [invoice] = await db.select().from(invoices).where(eq(invoices.shortId, shortId)).limit(1);
  return invoice && asRecord(invoice);
};

export const findInvoiceByPaymentHash = async (
  db: DbOrTx,
  paymentHash: string,
): Promise<InvoiceRecord | undefined> => {
  const [invoice] = await db
    .select()
    .from(invoices)
    .where(eq(invoices.paymentHash, paymentHash.toLowerCase()))
    .limit(1);
  return invoice && asRecord(invoice);
};

/** Row lock for the rest of the transaction; the worker's conditional updates wait on it. */
export const lockInvoiceForUpdate = async (db: DbOrTx, id: string): Promise<InvoiceRecord | undefined> => {
  const [invoice] = await db.select().from(invoices).where(eq(invoices.id, id)).for('update');
  return invoice && asRecord(invoice);
};

export const listOpenInvoices = async (db: DbOrTx, limit: number): Promise<InvoiceRecord[]> => {
  const rows = await db
    .select()
    .from(invoices)
    .where(eq(invoices.status, 'open'))
    .orderBy(asc(invoices.createdAt))
    .limit(limit);
  return rows.map(asRecord);
};

/** Conditional open → paid; false means another worker already moved it. */
export const markInvoicePaid = async (db: DbOrTx, id: string): Promise<boolean> => {
  const rows = await db
    .update(invoices)
    .set({ status: 'paid', paidAt: new Date() })
    .where(and(eq(invoices.id, id), eq(invoices.status, 'open')))
    .returning({ id: invoices.id });
  return rows.length > 0;
};

export const markInvoiceClosed = async (
  db: DbOrTx,
  id: string,
  status: 'expired' | 'cancelled',
): Promise<boolean> => {
  const rows = await db
    .update(invoices)
    .set({ status })
    .where(and(eq(invoices.id, id), eq(invoices.status, 'open')))
    .returning({ id: invoices.id });
  return rows.length > 0;
};
