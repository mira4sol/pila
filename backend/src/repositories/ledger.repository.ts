import { and, desc, eq, lt, sql, type SQL } from 'drizzle-orm';
import type { DbOrTx } from '../db/client.js';
import {
  accounts,
  ledgerEntries,
  ledgerTransactions,
  type AccountType,
  type EntryDirection,
  type LedgerTransaction,
  type LedgerTxType,
} from '../db/schema.js';

export interface NewLedgerTransaction {
  type: LedgerTxType;
  asset: string;
  referenceKey: string;
  metadata: Record<string, unknown>;
}

export interface NewLedgerEntry {
  ledgerTransactionId: string;
  accountId: string;
  asset: string;
  direction: EntryDirection;
  amount: bigint;
}

export interface AccountEntryRow {
  entryId: string;
  transactionId: string;
  type: LedgerTxType;
  asset: string;
  direction: EntryDirection;
  amount: bigint;
  referenceKey: string;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

export interface BalanceDriftRow {
  accountId: string;
  accountType: AccountType;
  asset: string;
  userId: string | null;
  cached: string;
  computed: string;
}

export interface AssetNetRow {
  asset: string;
  net: string;
}

export interface SystemBalanceRow {
  asset: string;
  balance: string;
}

/** Returns undefined when the reference key already exists (the idempotent-repost path). */
export const insertLedgerTransactionIfAbsent = async (
  db: DbOrTx,
  input: NewLedgerTransaction,
): Promise<LedgerTransaction | undefined> => {
  const [row] = await db
    .insert(ledgerTransactions)
    .values(input)
    .onConflictDoNothing({ target: ledgerTransactions.referenceKey })
    .returning();
  return row;
};

export const findLedgerTransactionByReferenceKey = async (
  db: DbOrTx,
  referenceKey: string,
): Promise<LedgerTransaction | undefined> => {
  const [row] = await db
    .select()
    .from(ledgerTransactions)
    .where(eq(ledgerTransactions.referenceKey, referenceKey))
    .limit(1);
  return row;
};

export const insertLedgerEntries = async (db: DbOrTx, entries: NewLedgerEntry[]): Promise<void> => {
  await db.insert(ledgerEntries).values(entries);
};

export const listEntriesForUser = async (
  db: DbOrTx,
  userId: string,
  opts: { asset?: string; limit: number; before?: Date },
): Promise<AccountEntryRow[]> => {
  const filters: SQL[] = [eq(accounts.userId, userId)];
  if (opts.asset) filters.push(eq(ledgerEntries.asset, opts.asset));
  if (opts.before) filters.push(lt(ledgerEntries.createdAt, opts.before));
  return db
    .select({
      entryId: ledgerEntries.id,
      transactionId: ledgerTransactions.id,
      type: ledgerTransactions.type,
      asset: ledgerEntries.asset,
      direction: ledgerEntries.direction,
      amount: ledgerEntries.amount,
      referenceKey: ledgerTransactions.referenceKey,
      metadata: ledgerTransactions.metadata,
      createdAt: ledgerEntries.createdAt,
    })
    .from(ledgerEntries)
    .innerJoin(accounts, eq(accounts.id, ledgerEntries.accountId))
    .innerJoin(ledgerTransactions, eq(ledgerTransactions.id, ledgerEntries.ledgerTransactionId))
    .where(and(...filters))
    .orderBy(desc(ledgerEntries.createdAt), desc(ledgerEntries.id))
    .limit(opts.limit);
};

const isDebitNormal = (debitNormalTypes: AccountType[]): SQL =>
  sql`a.type IN (${sql.join(
    debitNormalTypes.map((type) => sql`${type}::account_type`),
    sql`, `,
  )})`;

export const findAccountsWithBalanceDrift = async (
  db: DbOrTx,
  debitNormalTypes: AccountType[],
): Promise<BalanceDriftRow[]> => {
  const result = await db.execute<{
    account_id: string;
    account_type: AccountType;
    asset: string;
    user_id: string | null;
    cached: string;
    computed: string;
  }>(sql`
    SELECT a.id AS account_id, a.type AS account_type, a.asset, a.user_id,
           a.balance::text AS cached, s.computed::text AS computed
    FROM accounts a
    CROSS JOIN LATERAL (
      SELECT coalesce(sum(CASE
               WHEN (e.direction = 'debit') = (${isDebitNormal(debitNormalTypes)}) THEN e.amount
               ELSE -e.amount
             END), 0) AS computed
      FROM ledger_entries e
      WHERE e.account_id = a.id
    ) s
    WHERE a.balance <> s.computed
    ORDER BY a.asset, a.type, a.id
  `);
  return result.rows.map((row) => ({
    accountId: row.account_id,
    accountType: row.account_type,
    asset: row.asset,
    userId: row.user_id,
    cached: row.cached,
    computed: row.computed,
  }));
};

/** Per asset: Σ debit-normal balances − Σ credit-normal balances; zero when the books balance. */
export const sumNetBalancesByAsset = async (
  db: DbOrTx,
  debitNormalTypes: AccountType[],
): Promise<AssetNetRow[]> => {
  const result = await db.execute<{ asset: string; net: string }>(sql`
    SELECT a.asset,
           sum(CASE WHEN ${isDebitNormal(debitNormalTypes)} THEN a.balance ELSE -a.balance END)::text AS net
    FROM accounts a
    GROUP BY a.asset
    ORDER BY a.asset
  `);
  return result.rows;
};

export const listSystemAccountBalances = async (
  db: DbOrTx,
  type: Exclude<AccountType, 'user'>,
): Promise<SystemBalanceRow[]> => {
  const result = await db.execute<{ asset: string; balance: string }>(sql`
    SELECT a.asset, a.balance::text AS balance
    FROM accounts a
    WHERE a.type = ${type}::account_type AND a.user_id IS NULL
    ORDER BY a.asset
  `);
  return result.rows;
};
