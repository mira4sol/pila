import { and, desc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import type { DbOrTx } from '../db/client.js';
import { accounts, invoices, offramps, transfers, users, type User } from '../db/schema.js';

export interface PlatformUserStats {
  total: number;
  active: number;
  suspended: number;
  admins: number;
  newLast7Days: number;
  newLast30Days: number;
  kyc: {
    verified: number;
    pending: number;
    unverified: number;
    failed: number;
  };
}

export interface PlatformAssetHoldingRow {
  asset: string;
  balance: bigint;
  holdersCount: number;
}

export interface TodayAssetVolumeRow {
  asset: string;
  depositAmount: bigint;
  depositCount: number;
  transferAmount: bigint;
  internalTransferAmount: bigint;
  externalTransferAmount: bigint;
  transferCount: number;
  offrampAmount: bigint;
  offrampCount: number;
}

export interface PlatformActivityStats {
  deposits: { total: number; paid: number; open: number };
  transfers: { total: number; succeeded: number; pending: number; failed: number };
  offramps: { total: number; completed: number; pending: number; processing: number; failed: number };
}

export interface UserAccountBalanceRow {
  userId: string;
  asset: string;
  balance: bigint;
}

export interface UserActivityCounts {
  paidDepositsCount: number;
  transfersCount: number;
  completedOfframpsCount: number;
}

export interface ListUsersFilters {
  q?: string | undefined;
  kycStatus?: User['kycStatus'] | undefined;
  role?: User['role'] | undefined;
}

export const getPlatformUserStats = async (db: DbOrTx): Promise<PlatformUserStats> => {
  const result = await db.execute<{
    total: number;
    active: number;
    suspended: number;
    admins: number;
    new_last_7_days: number;
    new_last_30_days: number;
    kyc_verified: number;
    kyc_pending: number;
    kyc_unverified: number;
    kyc_failed: number;
  }>(sql`
    SELECT
      count(*)::int AS total,
      count(*) FILTER (WHERE status = 'active')::int AS active,
      count(*) FILTER (WHERE status = 'suspended')::int AS suspended,
      count(*) FILTER (WHERE role = 'admin')::int AS admins,
      count(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS new_last_7_days,
      count(*) FILTER (WHERE created_at >= now() - interval '30 days')::int AS new_last_30_days,
      count(*) FILTER (WHERE kyc_status = 'verified')::int AS kyc_verified,
      count(*) FILTER (WHERE kyc_status = 'pending')::int AS kyc_pending,
      count(*) FILTER (WHERE kyc_status = 'unverified')::int AS kyc_unverified,
      count(*) FILTER (WHERE kyc_status = 'failed')::int AS kyc_failed
    FROM users
  `);
  const row = result.rows[0];
  return {
    total: row?.total ?? 0,
    active: row?.active ?? 0,
    suspended: row?.suspended ?? 0,
    admins: row?.admins ?? 0,
    newLast7Days: row?.new_last_7_days ?? 0,
    newLast30Days: row?.new_last_30_days ?? 0,
    kyc: {
      verified: row?.kyc_verified ?? 0,
      pending: row?.kyc_pending ?? 0,
      unverified: row?.kyc_unverified ?? 0,
      failed: row?.kyc_failed ?? 0,
    },
  };
};

export const getPlatformAssetHoldings = async (db: DbOrTx): Promise<PlatformAssetHoldingRow[]> => {
  const result = await db.execute<{
    asset: string;
    total_balance: string;
    holders_count: number;
  }>(sql`
    SELECT
      asset,
      coalesce(sum(balance), 0)::text AS total_balance,
      count(*) FILTER (WHERE balance > 0)::int AS holders_count
    FROM accounts
    WHERE type = 'user'
    GROUP BY asset
  `);
  return result.rows.map((row) => ({
    asset: row.asset,
    balance: BigInt(row.total_balance),
    holdersCount: row.holders_count,
  }));
};

/**
 * Aggregates mutually exclusive money movements since `sinceUtc` per asset:
 * 1) External deposits credited to user accounts via ledger_transactions(type='deposit')
 *    (excludes internal invoice payments which are counted under transfers).
 * 2) Succeeded transfers (internal P2P/invoice/nearby + external Fiber).
 * 3) Completed fiat bank offramps.
 */
export const getTodayVolumeByAsset = async (
  db: DbOrTx,
  sinceUtc: Date,
): Promise<Map<string, TodayAssetVolumeRow>> => {
  const [depositsRes, transfersRes, offrampsRes] = await Promise.all([
    db.execute<{ asset: string; total_amount: string; tx_count: number }>(sql`
      SELECT
        e.asset,
        coalesce(sum(e.amount), 0)::text AS total_amount,
        count(DISTINCT t.id)::int AS tx_count
      FROM ledger_transactions t
      JOIN ledger_entries e ON e.ledger_transaction_id = t.id
      JOIN accounts a ON a.id = e.account_id
      WHERE t.type = 'deposit'
        AND e.direction = 'credit'
        AND a.type = 'user'
        AND t.created_at >= ${sinceUtc}
      GROUP BY e.asset
    `),
    db.execute<{
      asset: string;
      total_amount: string;
      internal_amount: string;
      external_amount: string;
      tx_count: number;
    }>(sql`
      SELECT
        asset,
        coalesce(sum(amount), 0)::text AS total_amount,
        coalesce(sum(amount) FILTER (WHERE kind = 'internal'), 0)::text AS internal_amount,
        coalesce(sum(amount) FILTER (WHERE kind = 'external'), 0)::text AS external_amount,
        count(*)::int AS tx_count
      FROM transfers
      WHERE status = 'succeeded'
        AND created_at >= ${sinceUtc}
      GROUP BY asset
    `),
    db.execute<{ asset: string; total_amount: string; tx_count: number }>(sql`
      SELECT
        asset,
        coalesce(sum(amount), 0)::text AS total_amount,
        count(*)::int AS tx_count
      FROM offramps
      WHERE status = 'completed'
        AND coalesce(completed_at, updated_at) >= ${sinceUtc}
      GROUP BY asset
    `),
  ]);

  const byAsset = new Map<string, TodayAssetVolumeRow>();
  const ensure = (asset: string): TodayAssetVolumeRow => {
    let entry = byAsset.get(asset);
    if (!entry) {
      entry = {
        asset,
        depositAmount: 0n,
        depositCount: 0,
        transferAmount: 0n,
        internalTransferAmount: 0n,
        externalTransferAmount: 0n,
        transferCount: 0,
        offrampAmount: 0n,
        offrampCount: 0,
      };
      byAsset.set(asset, entry);
    }
    return entry;
  };

  for (const row of depositsRes.rows) {
    const entry = ensure(row.asset);
    entry.depositAmount = BigInt(row.total_amount);
    entry.depositCount = row.tx_count;
  }
  for (const row of transfersRes.rows) {
    const entry = ensure(row.asset);
    entry.transferAmount = BigInt(row.total_amount);
    entry.internalTransferAmount = BigInt(row.internal_amount);
    entry.externalTransferAmount = BigInt(row.external_amount);
    entry.transferCount = row.tx_count;
  }
  for (const row of offrampsRes.rows) {
    const entry = ensure(row.asset);
    entry.offrampAmount = BigInt(row.total_amount);
    entry.offrampCount = row.tx_count;
  }

  return byAsset;
};

export const getPlatformActivityStats = async (db: DbOrTx): Promise<PlatformActivityStats> => {
  const [depositsRes, transfersRes, offrampsRes] = await Promise.all([
    db.execute<{ total: number; paid: number; open: number }>(sql`
      SELECT
        count(*)::int AS total,
        count(*) FILTER (WHERE status = 'paid')::int AS paid,
        count(*) FILTER (WHERE status = 'open')::int AS open
      FROM invoices
    `),
    db.execute<{ total: number; succeeded: number; pending: number; failed: number }>(sql`
      SELECT
        count(*)::int AS total,
        count(*) FILTER (WHERE status = 'succeeded')::int AS succeeded,
        count(*) FILTER (WHERE status = 'pending')::int AS pending,
        count(*) FILTER (WHERE status = 'failed')::int AS failed
      FROM transfers
    `),
    db.execute<{
      total: number;
      completed: number;
      pending: number;
      processing: number;
      failed: number;
    }>(sql`
      SELECT
        count(*)::int AS total,
        count(*) FILTER (WHERE status = 'completed')::int AS completed,
        count(*) FILTER (WHERE status = 'pending')::int AS pending,
        count(*) FILTER (WHERE status = 'processing')::int AS processing,
        count(*) FILTER (WHERE status = 'failed')::int AS failed
      FROM offramps
    `),
  ]);

  const d = depositsRes.rows[0];
  const t = transfersRes.rows[0];
  const o = offrampsRes.rows[0];

  return {
    deposits: { total: d?.total ?? 0, paid: d?.paid ?? 0, open: d?.open ?? 0 },
    transfers: {
      total: t?.total ?? 0,
      succeeded: t?.succeeded ?? 0,
      pending: t?.pending ?? 0,
      failed: t?.failed ?? 0,
    },
    offramps: {
      total: o?.total ?? 0,
      completed: o?.completed ?? 0,
      pending: o?.pending ?? 0,
      processing: o?.processing ?? 0,
      failed: o?.failed ?? 0,
    },
  };
};

export const listFilteredUsers = async (db: DbOrTx, filters: ListUsersFilters): Promise<User[]> => {
  const conditions: SQL[] = [];
  const trimmed = filters.q?.trim();
  if (trimmed) {
    const escaped = trimmed.replace(/[%_\\]/g, '\\$&');
    conditions.push(ilike(users.email, `%${escaped}%`));
  }
  if (filters.kycStatus) conditions.push(eq(users.kycStatus, filters.kycStatus));
  if (filters.role) conditions.push(eq(users.role, filters.role));

  return db
    .select()
    .from(users)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(users.createdAt));
};

export const listRecentUsers = async (db: DbOrTx, limit: number): Promise<User[]> =>
  db.select().from(users).orderBy(desc(users.createdAt)).limit(limit);

export const listUserAccountBalances = async (
  db: DbOrTx,
  userIds: readonly string[],
): Promise<UserAccountBalanceRow[]> => {
  if (userIds.length === 0) return [];
  const rows = await db
    .select({
      userId: accounts.userId,
      asset: accounts.asset,
      balance: accounts.balance,
    })
    .from(accounts)
    .where(and(eq(accounts.type, 'user'), inArray(accounts.userId, [...userIds])));

  return rows.flatMap((row) =>
    row.userId === null ? [] : [{ userId: row.userId, asset: row.asset, balance: row.balance }],
  );
};

export const getUserActivityCounts = async (db: DbOrTx, userId: string): Promise<UserActivityCounts> => {
  const [depositsRes, transfersRes, offrampsRes] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(invoices)
      .where(and(eq(invoices.userId, userId), eq(invoices.status, 'paid'))),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(transfers)
      .where(or(eq(transfers.senderUserId, userId), eq(transfers.recipientUserId, userId))),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(offramps)
      .where(and(eq(offramps.userId, userId), eq(offramps.status, 'completed'))),
  ]);

  return {
    paidDepositsCount: depositsRes[0]?.count ?? 0,
    transfersCount: transfersRes[0]?.count ?? 0,
    completedOfframpsCount: offrampsRes[0]?.count ?? 0,
  };
};
