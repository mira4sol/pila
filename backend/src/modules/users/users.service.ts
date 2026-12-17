import { defaultCurrencyFor, type CountryCode, type CurrencyCode } from '../../config/markets.js';
import { db } from '../../db/client.js';
import type { User } from '../../db/schema.js';
import {
  createUser,
  findUserByEmail,
  findUserById,
  updateUserProfile,
} from '../../repositories/users.repository.js';
import { badRequest, notFound } from '../../utils/errors.js';
import { ensureUserAccounts } from '../ledger/ledger.service.js';

export interface UserProfile {
  id: string;
  email: string;
  role: User['role'];
  country: string | null;
  defaultCurrency: string | null;
  kycStatus: User['kycStatus'];
  status: User['status'];
}

export interface UpdateProfileInput {
  country: CountryCode;
  defaultCurrency?: CurrencyCode | undefined;
}

export const toUserProfile = (user: User): UserProfile => ({
  id: user.id,
  email: user.email,
  role: user.role,
  country: user.country,
  defaultCurrency: user.defaultCurrency,
  kycStatus: user.kycStatus,
  status: user.status,
});

export const findOrCreateUserByEmail = async (email: string): Promise<{ user: User; created: boolean }> =>
  db.transaction(async (tx) => {
    const existing = await findUserByEmail(tx, email);
    const inserted = existing ? undefined : await createUser(tx, { email });
    const user = existing ?? inserted ?? (await findUserByEmail(tx, email));
    if (!user) throw new Error('User vanished after concurrent insert');
    await ensureUserAccounts(tx, user.id);
    return { user, created: inserted !== undefined };
  });

export const getUser = async (userId: string): Promise<User | undefined> => findUserById(db, userId);

export const getProfile = async (userId: string): Promise<UserProfile> => {
  const user = await findUserById(db, userId);
  if (!user) throw notFound('User not found');
  return toUserProfile(user);
};

export const updateProfile = async (userId: string, input: UpdateProfileInput): Promise<UserProfile> => {
  const marketCurrency = defaultCurrencyFor(input.country);
  if (input.defaultCurrency && input.defaultCurrency !== marketCurrency) {
    throw badRequest(`${input.defaultCurrency} is not available in ${input.country}`);
  }
  const user = await updateUserProfile(db, userId, {
    country: input.country,
    defaultCurrency: input.defaultCurrency ?? marketCurrency,
  });
  if (!user) throw notFound('User not found');
  return toUserProfile(user);
};
