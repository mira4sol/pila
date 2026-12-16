import { randomInt } from 'node:crypto';
import { config } from '../../config/index.js';
import { db } from '../../db/client.js';
import { renderOtpEmail } from '../../emails/otp-email.js';
import { sendEmail } from '../../emails/send-email.js';
import {
  consumeOtp,
  createOtp,
  findLatestActiveOtp,
  invalidateActiveOtps,
  registerOtpAttempt,
} from '../../repositories/otp.repository.js';
import { forbidden, unauthorized } from '../../utils/errors.js';
import { hmacSha256Hex, safeEqualHex } from '../../utils/hash.js';
import { signAccessToken } from '../../utils/jwt.js';
import { findOrCreateUserByEmail, toUserProfile, type UserProfile } from '../users/users.service.js';

export interface AuthSession {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: UserProfile;
  isNewUser: boolean;
}

const INVALID_CODE_MESSAGE = 'Invalid or expired code';

/** Keyed with the JWT secret so a leaked otp_codes table can't be brute-forced offline (only 10^6 codes). */
const hashOtp = (email: string, code: string): string => hmacSha256Hex(config.jwt.secret, `${email}:${code}`);

const generateCode = (): string => randomInt(0, 1_000_000).toString().padStart(6, '0');

export const requestOtp = async (email: string): Promise<void> => {
  const code = generateCode();
  const expiresAt = new Date(Date.now() + config.otp.ttlSeconds * 1000);
  await db.transaction(async (tx) => {
    await invalidateActiveOtps(tx, email);
    await createOtp(tx, { email, codeHash: hashOtp(email, code), expiresAt });
  });
  const ttlMinutes = Math.max(1, Math.round(config.otp.ttlSeconds / 60));
  await sendEmail({ to: email, ...renderOtpEmail({ code, ttlMinutes }) });
};

export const verifyOtp = async (email: string, code: string): Promise<AuthSession> => {
  const otp = await findLatestActiveOtp(db, email);
  if (!otp) throw unauthorized(INVALID_CODE_MESSAGE);
  if (!(await registerOtpAttempt(db, otp.id, config.otp.maxAttempts)))
    throw unauthorized(INVALID_CODE_MESSAGE);
  if (!safeEqualHex(hashOtp(email, code), otp.codeHash)) throw unauthorized(INVALID_CODE_MESSAGE);
  if (!(await consumeOtp(db, otp.id))) throw unauthorized(INVALID_CODE_MESSAGE);

  const { user, created } = await findOrCreateUserByEmail(email);
  if (user.status === 'suspended') throw forbidden('Account suspended');

  return {
    accessToken: signAccessToken({ userId: user.id, email: user.email }),
    tokenType: 'Bearer',
    expiresIn: config.jwt.ttlSeconds,
    user: toUserProfile(user),
    isNewUser: created,
  };
};
