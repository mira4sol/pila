import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { DbOrTx } from '../db/client.js';
import { accounts, type Account, type AccountType } from '../db/schema.js';

export interface AccountKey {
  type: AccountType;
  asset: string;
  userId: string | null;
}

export const insertAccountsIfMissing = async (db: DbOrTx, keys: AccountKey[]): Promise<number> => {
  if (keys.length === 0) return 0;
  const inserted = await db
    .insert(accounts)
    .values(keys)
    .onConflictDoNothing()
    .returning({ id: accounts.id });
  return inserted.length;
};

export const findAccountByKey = async (db: DbOrTx, key: AccountKey): Promise<Account | undefined> => {
  const [account] = await db
    .select()
    .from(accounts)
    .where(
      and(
        eq(accounts.type, key.type),
        eq(accounts.asset, key.asset),
        key.userId === null ? isNull(accounts.userId) : eq(accounts.userId, key.userId),
      ),
    )
    .limit(1);
  return account;
};

/** Row locks taken in id order so concurrent postings never deadlock on each other. */
export const lockAccountsForUpdate = async (db: DbOrTx, ids: string[]): Promise<Account[]> => {
  if (ids.length === 0) return [];
  return db.select().from(accounts).where(inArray(accounts.id, ids)).orderBy(asc(accounts.id)).for('update');
};

export const setAccountBalance = async (db: DbOrTx, id: string, balance: bigint): Promise<void> => {
  await db.update(accounts).set({ balance }).where(eq(accounts.id, id));
};

export const listAccountsByUser = async (db: DbOrTx, userId: string): Promise<Account[]> =>
  db.select().from(accounts).where(eq(accounts.userId, userId)).orderBy(asc(accounts.asset));

export const countSystemAccounts = async (db: DbOrTx): Promise<number> => {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(accounts)
    .where(isNull(accounts.userId));
  return row?.count ?? 0;
};
