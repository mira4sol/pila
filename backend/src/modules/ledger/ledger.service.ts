import { ASSET_SYMBOLS, isAssetSymbol, type AssetSymbol } from '../../config/assets.js';
import type { DbOrTx, Tx } from '../../db/client.js';
import type { Account, AccountType, EntryDirection, LedgerTxType } from '../../db/schema.js';
import {
  findAccountByKey,
  insertAccountsIfMissing,
  listAccountsByUser,
  lockAccountsForUpdate,
  setAccountBalance,
  type AccountKey,
} from '../../repositories/accounts.repository.js';
import {
  findLedgerTransactionByReferenceKey,
  insertLedgerEntries,
  insertLedgerTransactionIfAbsent,
  listEntriesForUser,
} from '../../repositories/ledger.repository.js';
import { conflict, insufficientFunds } from '../../utils/errors.js';
import {
  NORMAL_SIDE,
  type AccountRef,
  type PostLedgerTransactionInput,
  type PostLedgerTransactionResult,
  type PostingInput,
} from './ledger.types.js';

export interface UserLedgerEntry {
  entryId: string;
  transactionId: string;
  type: LedgerTxType;
  asset: AssetSymbol;
  direction: EntryDirection;
  amount: bigint;
  referenceKey: string;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

const SYSTEM_ACCOUNT_TYPES = [
  'node_float',
  'pending_outbound',
  'fees',
  'treasury',
] as const satisfies Exclude<AccountType, 'user'>[];

/** Ledger misuse is a programming error, not a client error: surface it as a 500 and log it. */
const ledgerInvariant = (message: string): Error => new Error(`Ledger invariant violated: ${message}`);

const assertPostingsValid = (entries: PostingInput[]): void => {
  if (entries.length < 2) throw ledgerInvariant('a transaction needs at least 2 entries');
  let debits = 0n;
  let credits = 0n;
  for (const entry of entries) {
    if (entry.amount <= 0n) throw ledgerInvariant('entry amounts must be positive');
    if (entry.direction === 'debit') debits += entry.amount;
    else credits += entry.amount;
  }
  if (debits !== credits) throw ledgerInvariant(`debits ${debits} do not equal credits ${credits}`);
};

const signedAmount = (account: Account, entry: PostingInput): bigint =>
  entry.direction === NORMAL_SIDE[account.type] ? entry.amount : -entry.amount;

const computeNewBalances = (accounts: Account[], entries: PostingInput[]): Map<string, bigint> => {
  const balances = new Map(accounts.map((account) => [account.id, account.balance]));
  const byId = new Map(accounts.map((account) => [account.id, account]));
  for (const entry of entries) {
    const account = byId.get(entry.accountId);
    const current = balances.get(entry.accountId);
    if (!account || current === undefined) throw ledgerInvariant(`account ${entry.accountId} not found`);
    balances.set(entry.accountId, current + signedAmount(account, entry));
  }
  return balances;
};

const errorField = (err: unknown, field: 'code' | 'constraint'): unknown =>
  err && typeof err === 'object' && field in err ? (err as Record<string, unknown>)[field] : undefined;

/** Drizzle wraps driver errors; the pg error may be the error itself or its `cause`. */
const isNegativeBalanceViolation = (err: unknown): boolean => {
  const candidates = [err, err instanceof Error ? err.cause : undefined];
  return candidates.some(
    (candidate) =>
      errorField(candidate, 'code') === '23514' &&
      errorField(candidate, 'constraint') === 'accounts_balance_non_negative',
  );
};

const writeBalance = async (tx: Tx, accountId: string, balance: bigint): Promise<void> => {
  try {
    await setAccountBalance(tx, accountId, balance);
  } catch (err) {
    if (isNegativeBalanceViolation(err)) throw insufficientFunds();
    throw err;
  }
};

export const postLedgerTransaction = async (
  tx: Tx,
  input: PostLedgerTransactionInput,
): Promise<PostLedgerTransactionResult> => {
  assertPostingsValid(input.entries);

  const transaction = await insertLedgerTransactionIfAbsent(tx, {
    type: input.type,
    asset: input.asset,
    referenceKey: input.referenceKey,
    metadata: input.metadata ?? {},
  });
  if (!transaction) {
    const existing = await findLedgerTransactionByReferenceKey(tx, input.referenceKey);
    if (!existing) throw ledgerInvariant(`reference key ${input.referenceKey} conflicted but was not found`);
    if (existing.type !== input.type || existing.asset !== input.asset) {
      throw conflict(`Reference key ${input.referenceKey} already used for a different ledger transaction`);
    }
    return { transaction: existing, created: false };
  }

  const accountIds = [...new Set(input.entries.map((entry) => entry.accountId))].sort();
  const locked = await lockAccountsForUpdate(tx, accountIds);
  if (locked.length !== accountIds.length) throw ledgerInvariant('one or more accounts do not exist');
  const wrongAsset = locked.find((account) => account.asset !== input.asset);
  if (wrongAsset)
    throw ledgerInvariant(`account ${wrongAsset.id} is ${wrongAsset.asset}, not ${input.asset}`);

  const newBalances = computeNewBalances(locked, input.entries);
  for (const balance of newBalances.values()) {
    if (balance < 0n) throw insufficientFunds();
  }

  await insertLedgerEntries(
    tx,
    input.entries.map((entry) => ({
      ledgerTransactionId: transaction.id,
      accountId: entry.accountId,
      asset: input.asset,
      direction: entry.direction,
      amount: entry.amount,
    })),
  );

  for (const account of locked) {
    const balance = newBalances.get(account.id);
    if (balance === undefined || balance === account.balance) continue;
    await writeBalance(tx, account.id, balance);
  }

  return { transaction, created: true };
};

export const ensureSystemAccounts = async (db: DbOrTx): Promise<void> => {
  const keys: AccountKey[] = ASSET_SYMBOLS.flatMap((asset) =>
    SYSTEM_ACCOUNT_TYPES.map((type) => ({ type, asset, userId: null })),
  );
  await insertAccountsIfMissing(db, keys);
};

export const ensureUserAccounts = async (db: DbOrTx, userId: string): Promise<void> => {
  await insertAccountsIfMissing(
    db,
    ASSET_SYMBOLS.map((asset) => ({ type: 'user', asset, userId })),
  );
};

export const getAccountId = async (db: DbOrTx, ref: AccountRef): Promise<string> => {
  const userId = ref.type === 'user' ? ref.userId : null;
  const account = await findAccountByKey(db, { type: ref.type, asset: ref.asset, userId });
  if (!account) {
    throw ledgerInvariant(`no ${ref.type} account for ${ref.asset}${userId ? ` (user ${userId})` : ''}`);
  }
  return account.id;
};

export const getUserBalances = async (
  db: DbOrTx,
  userId: string,
): Promise<{ asset: AssetSymbol; balance: bigint }[]> => {
  const accounts = await listAccountsByUser(db, userId);
  const balances = new Map<string, bigint>(accounts.map((account) => [account.asset, account.balance]));
  return ASSET_SYMBOLS.filter((asset) => balances.has(asset)).map((asset) => ({
    asset,
    balance: balances.get(asset) ?? 0n,
  }));
};

export const listUserLedgerEntries = async (
  db: DbOrTx,
  userId: string,
  opts: { asset?: AssetSymbol; limit: number; before?: Date },
): Promise<UserLedgerEntry[]> => {
  const rows = await listEntriesForUser(db, userId, opts);
  return rows.flatMap((row) => {
    const { asset } = row;
    return isAssetSymbol(asset) ? [{ ...row, asset }] : [];
  });
};
