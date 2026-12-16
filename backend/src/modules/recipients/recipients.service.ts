import { db } from '../../db/client.js';
import type { NewRecipient, Recipient } from '../../db/schema.js';
import {
  RECIPIENT_NICKNAME_CONSTRAINT,
  findActiveRecipientForUser,
  findActiveRecipientsByAccount,
  insertRecipient,
  listActiveRecipientsForUser,
  softDeleteRecipient,
  updateRecipientNickname,
} from '../../repositories/recipients.repository.js';
import { badRequest, conflict, isUniqueViolation, notFound } from '../../utils/errors.js';
import { findNgBank, type NgBank } from '../banks/banks.service.js';
import type { CreateRecipientInput, NgRecipientInput, UsRecipientInput } from './recipients.schemas.js';

export type { Recipient };

type RecipientRow = Omit<NewRecipient, 'nicknameKey'>;

const nicknameTaken = (nickname: string) => conflict(`You already have a recipient saved as "${nickname}"`);

const toNgRow = (userId: string, input: NgRecipientInput, bank: NgBank): RecipientRow => ({
  userId,
  nickname: input.nickname,
  country: 'NG',
  currency: 'NGN',
  accountHolderName: input.accountHolderName,
  bankName: bank.name,
  accountNumber: input.accountNumber,
  bankCode: bank.code,
});

const toUsRow = (userId: string, input: UsRecipientInput): RecipientRow => ({
  userId,
  nickname: input.nickname,
  country: 'US',
  currency: 'USD',
  accountHolderName: input.accountHolderName,
  holderType: input.holderType,
  bankName: input.bankName,
  accountNumber: input.accountNumber,
  email: input.email ?? null,
  achRoutingNumber: input.ach?.routingNumber ?? null,
  achAccountType: input.ach?.accountType ?? null,
  wireRoutingNumber: input.wire?.routingNumber ?? null,
  addressLine1: input.address?.line1 ?? null,
  addressLine2: input.address?.line2 ?? null,
  city: input.address?.city ?? null,
  state: input.address?.state ?? null,
  postalCode: input.address?.postalCode ?? null,
});

const routingNumbers = (recipient: Pick<Recipient, 'achRoutingNumber' | 'wireRoutingNumber'>): string[] =>
  [recipient.achRoutingNumber, recipient.wireRoutingNumber].filter((n): n is string => n !== null);

/** Account numbers are only unique within a bank, so a match also needs the same bank code / routing number. */
const isSameAccount = (existing: Recipient, row: RecipientRow): boolean => {
  if (row.country === 'NG') return existing.bankCode === row.bankCode;
  const incoming = routingNumbers({
    achRoutingNumber: row.achRoutingNumber ?? null,
    wireRoutingNumber: row.wireRoutingNumber ?? null,
  });
  return routingNumbers(existing).some((n) => incoming.includes(n));
};

const toRow = async (userId: string, input: CreateRecipientInput): Promise<RecipientRow> => {
  if (input.country === 'US') return toUsRow(userId, input);
  const bank = await findNgBank(input.bankCode);
  if (!bank) throw badRequest('Unknown bank code: pick a bank from GET /v1/banks/ng');
  return toNgRow(userId, input, bank);
};

export const createRecipient = async (userId: string, input: CreateRecipientInput): Promise<Recipient> => {
  const row = await toRow(userId, input);
  try {
    return await db.transaction(async (tx) => {
      const sameNumber = await findActiveRecipientsByAccount(tx, userId, row.country, row.accountNumber);
      const duplicate = sameNumber.find((existing) => isSameAccount(existing, row));
      if (duplicate) throw conflict(`This account is already saved as "${duplicate.nickname}"`);
      return insertRecipient(tx, row);
    });
  } catch (err) {
    if (isUniqueViolation(err, RECIPIENT_NICKNAME_CONSTRAINT)) throw nicknameTaken(input.nickname);
    throw err;
  }
};

export const listRecipients = async (
  userId: string,
  filter: { country?: Recipient['country'] | undefined },
): Promise<Recipient[]> => listActiveRecipientsForUser(db, userId, filter.country);

export const getRecipient = async (userId: string, id: string): Promise<Recipient> => {
  const recipient = await findActiveRecipientForUser(db, userId, id);
  if (!recipient) throw notFound('Recipient not found');
  return recipient;
};

export const renameRecipient = async (userId: string, id: string, nickname: string): Promise<Recipient> => {
  try {
    const recipient = await updateRecipientNickname(db, userId, id, nickname);
    if (!recipient) throw notFound('Recipient not found');
    return recipient;
  } catch (err) {
    if (isUniqueViolation(err, RECIPIENT_NICKNAME_CONSTRAINT)) throw nicknameTaken(nickname);
    throw err;
  }
};

export const deleteRecipient = async (userId: string, id: string): Promise<void> => {
  const deleted = await softDeleteRecipient(db, userId, id);
  if (!deleted) throw notFound('Recipient not found');
};
