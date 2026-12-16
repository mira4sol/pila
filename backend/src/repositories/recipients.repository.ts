import { and, desc, eq, isNull } from 'drizzle-orm';
import type { DbOrTx } from '../db/client.js';
import { recipients, type NewRecipient, type Recipient } from '../db/schema.js';

export const RECIPIENT_NICKNAME_CONSTRAINT = 'recipients_user_nickname_key';

const activeForUser = (userId: string) => and(eq(recipients.userId, userId), isNull(recipients.deletedAt));

const toNicknameKey = (nickname: string): string => nickname.trim().toLowerCase();

export const insertRecipient = async (
  db: DbOrTx,
  input: Omit<NewRecipient, 'nicknameKey'>,
): Promise<Recipient> => {
  const [row] = await db
    .insert(recipients)
    .values({ ...input, nicknameKey: toNicknameKey(input.nickname) })
    .returning();
  if (!row) throw new Error('Failed to insert recipients row');
  return row;
};

export const listActiveRecipientsForUser = async (
  db: DbOrTx,
  userId: string,
  country?: Recipient['country'],
): Promise<Recipient[]> =>
  db
    .select()
    .from(recipients)
    .where(and(activeForUser(userId), country ? eq(recipients.country, country) : undefined))
    .orderBy(desc(recipients.createdAt));

export const findActiveRecipientForUser = async (
  db: DbOrTx,
  userId: string,
  id: string,
): Promise<Recipient | undefined> => {
  const [row] = await db
    .select()
    .from(recipients)
    .where(and(eq(recipients.id, id), activeForUser(userId)))
    .limit(1);
  return row;
};

export const findActiveRecipientsByAccount = async (
  db: DbOrTx,
  userId: string,
  country: Recipient['country'],
  accountNumber: string,
): Promise<Recipient[]> =>
  db
    .select()
    .from(recipients)
    .where(
      and(
        activeForUser(userId),
        eq(recipients.country, country),
        eq(recipients.accountNumber, accountNumber),
      ),
    );

export const updateRecipientNickname = async (
  db: DbOrTx,
  userId: string,
  id: string,
  nickname: string,
): Promise<Recipient | undefined> => {
  const [row] = await db
    .update(recipients)
    .set({ nickname, nicknameKey: toNicknameKey(nickname) })
    .where(and(eq(recipients.id, id), activeForUser(userId)))
    .returning();
  return row;
};

/** Returns false when there was no active recipient with that id for the user. */
export const softDeleteRecipient = async (db: DbOrTx, userId: string, id: string): Promise<boolean> => {
  const rows = await db
    .update(recipients)
    .set({ deletedAt: new Date() })
    .where(and(eq(recipients.id, id), activeForUser(userId)))
    .returning({ id: recipients.id });
  return rows.length > 0;
};
