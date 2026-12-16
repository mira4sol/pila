import { desc, eq } from 'drizzle-orm';
import type { DbOrTx } from '../db/client.js';
import { kycVerifications } from '../db/schema.js';

export type KycVerification = typeof kycVerifications.$inferSelect;

export const createKycVerification = async (
  db: DbOrTx,
  input: { userId: string; referenceId: string; status: string },
): Promise<KycVerification> => {
  const [row] = await db.insert(kycVerifications).values(input).returning();
  if (!row) throw new Error('Failed to insert kyc_verifications row');
  return row;
};

export const findKycVerificationByReference = async (
  db: DbOrTx,
  referenceId: string,
): Promise<KycVerification | undefined> => {
  const [row] = await db
    .select()
    .from(kycVerifications)
    .where(eq(kycVerifications.referenceId, referenceId))
    .limit(1);
  return row;
};

export const findLatestKycVerificationForUser = async (
  db: DbOrTx,
  userId: string,
): Promise<KycVerification | undefined> => {
  const [row] = await db
    .select()
    .from(kycVerifications)
    .where(eq(kycVerifications.userId, userId))
    .orderBy(desc(kycVerifications.createdAt))
    .limit(1);
  return row;
};

export const updateKycVerification = async (
  db: DbOrTx,
  id: string,
  update: { status: string; resultSummary?: Record<string, unknown> },
): Promise<void> => {
  await db.update(kycVerifications).set(update).where(eq(kycVerifications.id, id));
};
