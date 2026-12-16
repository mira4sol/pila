import { and, eq } from 'drizzle-orm';
import type { DbOrTx } from '../db/client.js';
import { anchorCounterparties, type AnchorCounterpartyRow, type PayoutRailType } from '../db/schema.js';

export const findAnchorCounterparty = async (
  db: DbOrTx,
  recipientId: string,
  rail: PayoutRailType,
): Promise<AnchorCounterpartyRow | undefined> => {
  const [row] = await db
    .select()
    .from(anchorCounterparties)
    .where(and(eq(anchorCounterparties.recipientId, recipientId), eq(anchorCounterparties.rail, rail)))
    .limit(1);
  return row;
};

/** Keeps the first row when two requests create the same counterparty concurrently. */
export const saveAnchorCounterparty = async (
  db: DbOrTx,
  values: Omit<AnchorCounterpartyRow, 'id' | 'createdAt'>,
): Promise<AnchorCounterpartyRow> => {
  await db.insert(anchorCounterparties).values(values).onConflictDoNothing();
  const saved = await findAnchorCounterparty(db, values.recipientId, values.rail);
  if (!saved) throw new Error('Anchor counterparty vanished after insert');
  return saved;
};
