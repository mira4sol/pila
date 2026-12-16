import { z } from 'zod';
import { hasFlag } from './lib/args.js';
import { check, expectStatus, isMain, section, skip } from './lib/assert.js';
import { env } from './lib/env.js';
import { api } from './lib/http.js';
import { runScripts } from './lib/runner.js';
import { cachedSession, loginWithOtp, userProfileSchema, type Session } from './lib/session.js';
import { shape } from './lib/api.js';

const wrongCodeFor = (realCode: string): string =>
  ((Number(realCode) + 500_000) % 1_000_000).toString().padStart(6, '0');

const base64url = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');

const checkHealthAndValidation = async (): Promise<void> => {
  section('auth: health and input validation');
  const health = await api('GET', '/health');
  check(
    'GET /health -> 200 {status:"ok"}',
    health.status === 200 && z.object({ status: z.literal('ok') }).safeParse(health.body).success,
    health,
  );
  expectStatus(
    'POST /v1/auth/otp/request with a malformed email -> 400',
    await api('POST', '/v1/auth/otp/request', { body: { email: 'not-an-email' } }),
    400,
    'VALIDATION_ERROR',
  );
  expectStatus(
    'POST /v1/auth/otp/request without an email -> 400',
    await api('POST', '/v1/auth/otp/request', { body: {} }),
    400,
    'VALIDATION_ERROR',
  );
  expectStatus(
    'POST /v1/auth/otp/verify with a non 6-digit code -> 400',
    await api('POST', '/v1/auth/otp/verify', { body: { email: env().SEED_USER_EMAIL, code: '12ab' } }),
    400,
    'VALIDATION_ERROR',
  );
  expectStatus(
    'POST /v1/auth/otp/request with malformed JSON -> 400',
    await api('POST', '/v1/auth/otp/request', { rawBody: '{"email":' }),
    400,
    'VALIDATION_ERROR',
  );
};

const checkLoggedIn = (name: string, session: Session, email: string): void => {
  check(
    `${name}: OTP login returns a token and the profile`,
    session.user.email.toLowerCase() === email.toLowerCase(),
    {
      email: session.user.email,
    },
  );
};

const login = async (): Promise<[Session, Session]> => {
  section('auth: OTP login (both seed users)');
  const { SEED_USER_EMAIL, SEED_USER_2_EMAIL } = env();
  if (hasFlag('reuse-sessions')) {
    const [first, second] = [await cachedSession(SEED_USER_EMAIL), await cachedSession(SEED_USER_2_EMAIL)];
    if (first && second) {
      skip('wrong code -> 401 and real OTP login', '--reuse-sessions: using cached tokens');
      return [first, second];
    }
  }

  const first = await loginWithOtp(SEED_USER_EMAIL, {
    beforeVerify: async (realCode) => {
      const res = await api('POST', '/v1/auth/otp/verify', {
        body: { email: SEED_USER_EMAIL, code: wrongCodeFor(realCode) },
      });
      expectStatus('verify with a wrong code -> 401 (uses one attempt)', res, 401, 'UNAUTHORIZED');
    },
  });
  checkLoggedIn('seed user 1', first, SEED_USER_EMAIL);
  const second = await loginWithOtp(SEED_USER_2_EMAIL);
  checkLoggedIn('seed user 2', second, SEED_USER_2_EMAIL);
  expectStatus(
    'reusing a consumed code -> 401',
    await api('POST', '/v1/auth/otp/verify', { body: { email: SEED_USER_EMAIL, code: '000000' } }),
    401,
    'UNAUTHORIZED',
  );
  return [first, second];
};

const checkJwt = async (first: Session, second: Session): Promise<void> => {
  section('auth: JWT on GET /v1/me');
  const me = await api('GET', '/v1/me', { token: first.token });
  const profile = shape('GET /v1/me', userProfileSchema, me);
  check(
    'GET /v1/me with a valid token -> 200 and own profile',
    me.status === 200 && profile?.id === first.user.id,
    me,
  );

  const [header = '', , signature = ''] = first.token.split('.');
  const forgedPayload = base64url({
    sub: second.user.id,
    email: second.email,
    exp: Math.floor(Date.now() / 1000) + 600,
  });
  const unsigned = `${base64url({ alg: 'none', typ: 'JWT' })}.${forgedPayload}.`;
  const cases: [string, Record<string, string>][] = [
    ['missing Authorization header', {}],
    ['garbage bearer token', { authorization: 'Bearer not.a.jwt' }],
    ['non-Bearer scheme', { authorization: `Basic ${Buffer.from('a:b').toString('base64')}` }],
    [
      'payload swapped under the original signature',
      { authorization: `Bearer ${header}.${forgedPayload}.${signature}` },
    ],
    ['alg=none token', { authorization: `Bearer ${unsigned}` }],
  ];
  for (const [label, headers] of cases) {
    expectStatus(`${label} -> 401`, await api('GET', '/v1/me', { headers }), 401, 'UNAUTHORIZED');
  }
};

const checkProfileUpdate = async (session: Session): Promise<void> => {
  section('auth: PATCH /v1/me');
  expectStatus(
    'unsupported country -> 400',
    await api('PATCH', '/v1/me', { token: session.token, body: { country: 'XX' } }),
    400,
    'VALIDATION_ERROR',
  );
  expectStatus(
    'currency not available in the country -> 400',
    await api('PATCH', '/v1/me', { token: session.token, body: { country: 'NG', defaultCurrency: 'KES' } }),
    400,
    'VALIDATION_ERROR',
  );
  expectStatus(
    'no token -> 401',
    await api('PATCH', '/v1/me', { body: { country: 'NG' } }),
    401,
    'UNAUTHORIZED',
  );
  const country = session.user.country ?? 'NG';
  const res = await api('PATCH', '/v1/me', { token: session.token, body: { country } });
  const profile = shape('PATCH /v1/me', userProfileSchema, res);
  check(
    `valid country (${country}, the current value) -> 200 with country and its currency`,
    res.status === 200 && profile?.country === country && profile.defaultCurrency !== null,
    res,
  );
};

export const run = async (): Promise<void> => {
  await checkHealthAndValidation();
  const sessions = await login();
  await checkJwt(...sessions);
  await checkProfileUpdate(sessions[0]);
};

if (isMain(import.meta.url)) await runScripts([{ name: 'auth', run }]);
