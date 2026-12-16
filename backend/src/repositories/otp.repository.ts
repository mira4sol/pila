import { and, desc, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import type { DbOrTx } from '../db/client.js';
import { otpCodes } from '../db/schema.js';

export type OtpCode = typeof otpCodes.$inferSelect;

export const invalidateActiveOtps = async (db: DbOrTx, email: string): Promise<void> => {
  await db
    .update(otpCodes)
    .set({ consumedAt: new Date() })
    .where(and(eq(otpCodes.email, email), isNull(otpCodes.consumedAt)));
};

export const createOtp = async (
  db: DbOrTx,
  input: { email: string; codeHash: string; expiresAt: Date },
): Promise<void> => {
  await db.insert(otpCodes).values(input);
};

export const findLatestActiveOtp = async (db: DbOrTx, email: string): Promise<OtpCode | undefined> => {
  const [otp] = await db
    .select()
    .from(otpCodes)
    .where(and(eq(otpCodes.email, email), isNull(otpCodes.consumedAt), gt(otpCodes.expiresAt, new Date())))
    .orderBy(desc(otpCodes.createdAt))
    .limit(1);
  return otp;
};

/** Atomically counts an attempt; returns false when the code is consumed or already out of attempts. */
export const registerOtpAttempt = async (db: DbOrTx, id: string, maxAttempts: number): Promise<boolean> => {
  const rows = await db
    .update(otpCodes)
    .set({ attempts: sql`${otpCodes.attempts} + 1` })
    .where(and(eq(otpCodes.id, id), isNull(otpCodes.consumedAt), lt(otpCodes.attempts, maxAttempts)))
    .returning({ id: otpCodes.id });
  return rows.length > 0;
};

export const consumeOtp = async (db: DbOrTx, id: string): Promise<boolean> => {
  const rows = await db
    .update(otpCodes)
    .set({ consumedAt: new Date() })
    .where(and(eq(otpCodes.id, id), isNull(otpCodes.consumedAt)))
    .returning({ id: otpCodes.id });
  return rows.length > 0;
};
