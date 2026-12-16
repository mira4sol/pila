import { and, eq } from 'drizzle-orm';
import type { DbOrTx } from '../db/client.js';
import { idempotencyKeys } from '../db/schema.js';

export type IdempotencyKey = typeof idempotencyKeys.$inferSelect;

export interface NewIdempotencyKey {
  userId: string;
  key: string;
  requestHash: string;
}

/** Returns the new row, or undefined when (user, key) already exists. */
export const insertIdempotencyKeyIfAbsent = async (
  db: DbOrTx,
  input: NewIdempotencyKey,
): Promise<IdempotencyKey | undefined> => {
  const [row] = await db
    .insert(idempotencyKeys)
    .values({ ...input, status: 'in_progress' })
    .onConflictDoNothing({ target: [idempotencyKeys.userId, idempotencyKeys.key] })
    .returning();
  return row;
};

export const findIdempotencyKey = async (
  db: DbOrTx,
  userId: string,
  key: string,
): Promise<IdempotencyKey | undefined> => {
  const [row] = await db
    .select()
    .from(idempotencyKeys)
    .where(and(eq(idempotencyKeys.userId, userId), eq(idempotencyKeys.key, key)))
    .limit(1);
  return row;
};

export const completeIdempotencyKey = async (
  db: DbOrTx,
  id: string,
  responseStatus: number,
  responseBody: unknown,
): Promise<void> => {
  await db
    .update(idempotencyKeys)
    .set({ status: 'completed', responseStatus, responseBody })
    .where(eq(idempotencyKeys.id, id));
};

export const deleteIdempotencyKey = async (db: DbOrTx, id: string): Promise<void> => {
  await db.delete(idempotencyKeys).where(eq(idempotencyKeys.id, id));
};
