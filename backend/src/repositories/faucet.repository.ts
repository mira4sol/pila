import { and, desc, eq, lt, sql } from 'drizzle-orm';
import type { AssetSymbol } from '../config/assets.js';
import type { DbOrTx, Tx } from '../db/client.js';
import { faucetClaims, type FaucetClaim } from '../db/schema.js';

export type FaucetClaimRecord = Omit<FaucetClaim, 'asset'> & { asset: AssetSymbol };
export type NewFaucetClaimRecord = Omit<typeof faucetClaims.$inferInsert, 'asset'> & {
  asset: AssetSymbol;
};

const asRecord = (claim: FaucetClaim): FaucetClaimRecord => claim as FaucetClaimRecord;

/**
 * Serializes concurrent faucet claims for the same (user, asset) inside a DB transaction without
 * taking row locks in an order that could conflict with `postLedgerTransaction`.
 */
export const acquireFaucetLock = async (tx: Tx, userId: string, asset: AssetSymbol): Promise<void> => {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`faucet:${userId}`}), hashtext(${asset}))`);
};

export const insertFaucetClaim = async (
  db: DbOrTx,
  values: NewFaucetClaimRecord,
): Promise<FaucetClaimRecord> => {
  const [claim] = await db.insert(faucetClaims).values(values).returning();
  if (!claim) throw new Error('Faucet claim insert returned no row');
  return asRecord(claim);
};

export const findLatestFaucetClaim = async (
  db: DbOrTx,
  userId: string,
  asset: AssetSymbol,
): Promise<FaucetClaimRecord | undefined> => {
  const [claim] = await db
    .select()
    .from(faucetClaims)
    .where(and(eq(faucetClaims.userId, userId), eq(faucetClaims.asset, asset)))
    .orderBy(desc(faucetClaims.createdAt), desc(faucetClaims.id))
    .limit(1);
  return claim && asRecord(claim);
};

export const findFaucetClaimForUser = async (
  db: DbOrTx,
  id: string,
  userId: string,
): Promise<FaucetClaimRecord | undefined> => {
  const [claim] = await db
    .select()
    .from(faucetClaims)
    .where(and(eq(faucetClaims.id, id), eq(faucetClaims.userId, userId)))
    .limit(1);
  return claim && asRecord(claim);
};

export const listFaucetClaimsForUser = async (
  db: DbOrTx,
  userId: string,
  options: { limit: number; before?: Date },
): Promise<FaucetClaimRecord[]> => {
  const owned = eq(faucetClaims.userId, userId);
  const rows = await db
    .select()
    .from(faucetClaims)
    .where(options.before ? and(owned, lt(faucetClaims.createdAt, options.before)) : owned)
    .orderBy(desc(faucetClaims.createdAt), desc(faucetClaims.id))
    .limit(options.limit);
  return rows.map(asRecord);
};
