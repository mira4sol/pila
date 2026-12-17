import { eq, inArray, sql } from 'drizzle-orm';
import type { DbOrTx } from '../db/client.js';
import { users, type User } from '../db/schema.js';

const normalizeEmail = (email: string): string => email.trim().toLowerCase();

export const findUserByEmail = async (db: DbOrTx, email: string): Promise<User | undefined> => {
  const [user] = await db
    .select()
    .from(users)
    .where(sql`lower(${users.email}) = ${normalizeEmail(email)}`)
    .limit(1);
  return user;
};

export const findUserById = async (db: DbOrTx, id: string): Promise<User | undefined> => {
  const [user] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return user;
};

export const findUserEmailsByIds = async (
  db: DbOrTx,
  ids: readonly string[],
): Promise<Map<string, string>> => {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(inArray(users.id, [...ids]));
  return new Map(rows.map((row) => [row.id, row.email]));
};

/** Returns undefined when another request created the same email concurrently (unique on lower(email)). */
export const createUser = async (db: DbOrTx, input: { email: string }): Promise<User | undefined> => {
  const [user] = await db
    .insert(users)
    .values({ email: normalizeEmail(input.email) })
    .onConflictDoNothing()
    .returning();
  return user;
};

export const updateUserKycStatus = async (
  db: DbOrTx,
  userId: string,
  status: User['kycStatus'],
): Promise<User | undefined> => {
  const [user] = await db.update(users).set({ kycStatus: status }).where(eq(users.id, userId)).returning();
  return user;
};

export const updateUserRole = async (
  db: DbOrTx,
  userId: string,
  role: User['role'],
): Promise<User | undefined> => {
  const [user] = await db.update(users).set({ role }).where(eq(users.id, userId)).returning();
  return user;
};

export const updateUserProfile = async (
  db: DbOrTx,
  userId: string,
  profile: Pick<User, 'country' | 'defaultCurrency'>,
): Promise<User | undefined> => {
  const [user] = await db
    .update(users)
    .set({ country: profile.country, defaultCurrency: profile.defaultCurrency })
    .where(eq(users.id, userId))
    .returning();
  return user;
};
