import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { argValue } from './args.js';
import { env } from './env.js';
import { api, errorCode } from './http.js';
import { note } from './assert.js';

export const userProfileSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  country: z.string().nullable(),
  defaultCurrency: z.string().nullable(),
  kycStatus: z.enum(['unverified', 'pending', 'verified', 'failed']),
  status: z.enum(['active', 'suspended']),
});
export type UserProfile = z.infer<typeof userProfileSchema>;

const authSessionSchema = z.object({
  accessToken: z.string().min(1),
  tokenType: z.literal('Bearer'),
  expiresIn: z.number().int().positive(),
  user: userProfileSchema,
  isNewUser: z.boolean(),
});

export interface Session {
  email: string;
  token: string;
  user: UserProfile;
}

const cacheSchema = z.record(z.string(), z.object({ token: z.string(), expiresAt: z.number() }));
type TokenCache = z.infer<typeof cacheSchema>;

const CACHE_DIR = new URL('../../../.local/', import.meta.url);
const CACHE_FILE = new URL('verify-tokens.json', CACHE_DIR);
const MIN_REMAINING_MS = 5 * 60_000;
const OTP_PATTERN = /^\d{6}$/;

const readCache = async (): Promise<TokenCache> => {
  try {
    const parsed = cacheSchema.safeParse(JSON.parse(await readFile(CACHE_FILE, 'utf8')));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
};

const writeCache = async (email: string, token: string, expiresInSeconds: number): Promise<void> => {
  const cache = await readCache();
  const now = Date.now();
  const fresh = Object.fromEntries(Object.entries(cache).filter(([, entry]) => entry.expiresAt > now));
  fresh[email] = { token, expiresAt: now + expiresInSeconds * 1000 };
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(CACHE_FILE, JSON.stringify(fresh, null, 2), { mode: 0o600 });
  await chmod(CACHE_FILE, 0o600);
};

const otpArgName = (email: string): string | undefined => {
  const { SEED_USER_EMAIL, SEED_USER_2_EMAIL, VERIFY_UNVERIFIED_EMAIL } = env();
  if (email === SEED_USER_EMAIL) return 'otp1';
  if (email === SEED_USER_2_EMAIL) return 'otp2';
  if (email === VERIFY_UNVERIFIED_EMAIL) return 'otp3';
  return undefined;
};

const usedArgCodes = new Set<string>();

const unusedArgCode = (email: string): string | undefined => {
  const name = otpArgName(email);
  const code = name === undefined ? undefined : argValue(name);
  if (name === undefined || code === undefined || usedArgCodes.has(name)) return undefined;
  usedArgCodes.add(name);
  if (!OTP_PATTERN.test(code)) throw new Error(`--${name} must be 6 digits`);
  return code;
};

const promptCode = async (email: string): Promise<string> => {
  if (!process.stdin.isTTY) {
    throw new Error(`No OTP for ${email}: pass --${otpArgName(email) ?? 'otpN'}=<code> or run in a terminal`);
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const answer = (await rl.question(`   >> Enter the 6-digit code emailed to ${email}: `)).trim();
      if (OTP_PATTERN.test(answer)) return answer;
      console.log('   .. that is not 6 digits, try again');
    }
  } finally {
    rl.close();
  }
  throw new Error(`No valid OTP entered for ${email}`);
};

export const requestOtp = async (email: string): Promise<void> => {
  const res = await api('POST', '/v1/auth/otp/request', { body: { email } });
  if (res.status !== 202) {
    throw new Error(`OTP request for ${email} failed: HTTP ${res.status} ${errorCode(res) ?? ''}`.trim());
  }
};

export interface LoginOptions {
  /** Runs with the real code before it is submitted (e.g. to try a code that is certainly wrong). */
  beforeVerify?: (realCode: string) => Promise<void>;
}

/** Full OTP login. A code given via --otpN is assumed to belong to an already-requested OTP. */
export const loginWithOtp = async (email: string, options: LoginOptions = {}): Promise<Session> => {
  let code = unusedArgCode(email);
  if (code === undefined) {
    await requestOtp(email);
    note(`sign-in code requested for ${email}`);
    code = await promptCode(email);
  } else {
    note(`using the code from --${otpArgName(email) ?? 'otp'} for ${email} (no new code requested)`);
  }
  await options.beforeVerify?.(code);
  return verifyOtp(email, code);
};

/** Exchanges an already-emailed code for a JWT and caches it for every script. */
export const verifyOtp = async (email: string, code: string): Promise<Session> => {
  if (!OTP_PATTERN.test(code)) throw new Error('OTP must be 6 digits');
  const res = await api('POST', '/v1/auth/otp/verify', { body: { email, code } });
  if (res.status !== 200) {
    throw new Error(`OTP verify for ${email} failed: HTTP ${res.status} ${errorCode(res) ?? ''}`.trim());
  }
  const parsed = authSessionSchema.safeParse(res.body);
  if (!parsed.success) throw new Error(`OTP verify for ${email} returned an unexpected body shape`);
  await writeCache(email, parsed.data.accessToken, parsed.data.expiresIn);
  return { email, token: parsed.data.accessToken, user: parsed.data.user };
};

const fetchProfile = async (token: string): Promise<UserProfile | undefined> => {
  const res = await api('GET', '/v1/me', { token });
  const parsed = userProfileSchema.safeParse(res.body);
  return res.status === 200 && parsed.success ? parsed.data : undefined;
};

export const cachedSession = async (email: string): Promise<Session | undefined> => {
  const entry = (await readCache())[email];
  if (!entry || entry.expiresAt - Date.now() < MIN_REMAINING_MS) return undefined;
  const user = await fetchProfile(entry.token);
  return user ? { email, token: entry.token, user } : undefined;
};

/** Cached token if still valid server-side, otherwise an interactive OTP login. */
export const getSession = async (email: string): Promise<Session> =>
  (await cachedSession(email)) ?? loginWithOtp(email);

export const seedSessions = async (): Promise<[Session, Session]> => {
  const { SEED_USER_EMAIL, SEED_USER_2_EMAIL } = env();
  const first = await getSession(SEED_USER_EMAIL);
  const second = await getSession(SEED_USER_2_EMAIL);
  return [first, second];
};

export const tokenCachePath = (): string => fileURLToPath(CACHE_FILE);
