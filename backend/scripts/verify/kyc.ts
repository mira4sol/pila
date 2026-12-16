import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { hmacSha256Hex } from '../../src/utils/hash.js';
import { sameJson, shape } from './lib/api.js';
import { check, expectStatus, isMain, note, section, skip } from './lib/assert.js';
import { env } from './lib/env.js';
import { api, type ApiResponse } from './lib/http.js';
import { newIdempotencyKey } from './lib/idempotency.js';
import { runScripts } from './lib/runner.js';
import { getSession, seedSessions, type Session } from './lib/session.js';

type DojahStatus = 'Ongoing' | 'Pending' | 'Completed' | 'Failed' | 'Abandoned';

const kycStatusSchema = z.object({
  kycStatus: z.enum(['unverified', 'pending', 'verified', 'failed']),
  latestVerification: z
    .object({ referenceId: z.string(), status: z.string(), createdAt: z.string(), updatedAt: z.string() })
    .nullable(),
});
type KycStatus = z.infer<typeof kycStatusSchema>;

const kycSessionSchema = z.strictObject({ widgetId: z.string().min(1), referenceId: z.string().min(1) });

/** Shaped like a Dojah kyc_widget delivery; no real personal data. */
const dojahPayload = (referenceId: string, verificationStatus: DojahStatus, passed: boolean): string =>
  JSON.stringify({
    reference_id: referenceId,
    widget_id: 'verify-script',
    verification_status: verificationStatus,
    status: verificationStatus === 'Completed' ? true : passed,
    message: 'Successfully completed the verification.',
    id_type: 'NIN',
    verification_type: 'NIN',
    verification_mode: 'LIVENESS',
    aml: { status: true },
    data: {
      user_data: { status: true, message: '' },
      government_data: { status: true, message: '' },
      selfie: { status: passed, message: passed ? '' : 'Selfie does not match' },
      business_data: { note: 'no status wrapper' },
    },
    metadata: { nonce: randomBytes(8).toString('hex') },
  });

const sign = (raw: string, secret = env().DOJAH_WEBHOOK_SECRET): string => hmacSha256Hex(secret, raw);

const postWebhook = (raw: string, signature?: string): Promise<ApiResponse> =>
  api('POST', '/v1/webhooks/dojah', {
    rawBody: raw,
    headers: signature === undefined ? {} : { 'x-dojah-signature': signature },
  });

const kycStatus = async (session: Session): Promise<KycStatus | undefined> =>
  shape('GET /v1/kyc/status', kycStatusSchema, await api('GET', '/v1/kyc/status', { token: session.token }));

const isAck = (res: ApiResponse, duplicate: boolean): boolean => {
  const parsed = z
    .object({ received: z.literal(true), duplicate: z.literal(true).optional() })
    .safeParse(res.body);
  return res.status === 200 && parsed.success && (parsed.data.duplicate === true) === duplicate;
};

const checkSeedUsers = async (sessions: Session[]): Promise<Map<string, KycStatus | undefined>> => {
  section('kyc: seed users');
  const snapshot = new Map<string, KycStatus | undefined>();
  for (const session of sessions) {
    const status = await kycStatus(session);
    snapshot.set(session.email, status);
    check(`${session.email} is verified (GET /v1/kyc/status)`, status?.kycStatus === 'verified', status);
    expectStatus(
      `${session.email}: POST /v1/kyc/session when already verified -> 409`,
      await api('POST', '/v1/kyc/session', { token: session.token }),
      409,
      'CONFLICT',
    );
  }
  expectStatus(
    'GET /v1/kyc/status without a token -> 401',
    await api('GET', '/v1/kyc/status'),
    401,
    'UNAUTHORIZED',
  );
  return snapshot;
};

const checkWebhookAuth = async (): Promise<boolean> => {
  section('kyc: Dojah webhook signature and idempotency');
  const raw = dojahPayload(
    `verify_unknown_${Date.now()}_${randomBytes(4).toString('hex')}`,
    'Completed',
    true,
  );

  if (env().DOJAH_WEBHOOK_IP_ALLOWLIST !== undefined) {
    expectStatus(
      'signed webhook from a non-allowlisted IP -> 403',
      await postWebhook(raw, sign(raw)),
      403,
      'FORBIDDEN',
    );
    skip(
      'signature and replay checks',
      'DOJAH_WEBHOOK_IP_ALLOWLIST is set, so this client is rejected first',
    );
    return false;
  }

  expectStatus('missing x-dojah-signature -> 401', await postWebhook(raw), 401, 'UNAUTHORIZED');
  expectStatus(
    'signature made with the wrong secret -> 401',
    await postWebhook(raw, sign(raw, `${env().DOJAH_WEBHOOK_SECRET}x`)),
    401,
    'UNAUTHORIZED',
  );
  expectStatus('non-hex signature -> 401', await postWebhook(raw, 'not-a-signature'), 401, 'UNAUTHORIZED');
  expectStatus(
    'body changed after signing -> 401',
    await postWebhook(raw.replace('"Completed"', '"Failed"'), sign(raw)),
    401,
    'UNAUTHORIZED',
  );

  const first = await postWebhook(raw, sign(raw));
  check('valid signature, unknown reference_id -> 200 {received:true}', isAck(first, false), first);
  const second = await postWebhook(raw, sign(raw));
  check('replay of the same bytes -> 200 {duplicate:true}', isAck(second, true), second);

  const malformed = '{"reference_id":';
  expectStatus(
    'signed but malformed JSON -> 400',
    await postWebhook(malformed, sign(malformed)),
    400,
    'VALIDATION_ERROR',
  );
  const badStatus = JSON.stringify({ reference_id: 'verify_bad_status', verification_status: 'Approved' });
  expectStatus(
    'signed payload with an unknown verification_status -> 400',
    await postWebhook(badStatus, sign(badStatus)),
    400,
    'VALIDATION_ERROR',
  );
  return true;
};

const checkSeedUsersUnchanged = async (
  sessions: Session[],
  snapshot: Map<string, KycStatus | undefined>,
): Promise<void> => {
  for (const session of sessions) {
    const after = await kycStatus(session);
    check(
      `${session.email}: KYC state unchanged by the webhooks`,
      sameJson(after, snapshot.get(session.email)),
      {
        before: snapshot.get(session.email),
        after,
      },
    );
  }
};

const sendSigned = async (
  name: string,
  referenceId: string,
  status: DojahStatus,
  passed: boolean,
): Promise<void> => {
  const raw = dojahPayload(referenceId, status, passed);
  const res = await postWebhook(raw, sign(raw));
  check(`${name} -> 200`, isAck(res, false), res);
};

const expectUserKyc = async (
  name: string,
  session: Session,
  userStatus: KycStatus['kycStatus'],
  referenceId: string,
  rowStatus: string,
): Promise<void> => {
  const status = await kycStatus(session);
  check(
    name,
    status?.kycStatus === userStatus &&
      status.latestVerification?.referenceId === referenceId &&
      status.latestVerification.status === rowStatus,
    status,
  );
};

const checkGating = async (session: Session): Promise<void> => {
  const { SEED_USER_EMAIL } = env();
  const post = (path: string, body: unknown): Promise<ApiResponse> =>
    api('POST', path, { token: session.token, idempotencyKey: newIdempotencyKey(), body });
  expectStatus(
    'POST /v1/deposits before KYC -> 403',
    await post('/v1/deposits', { asset: 'CKB', amount: '1' }),
    403,
    'KYC_REQUIRED',
  );
  expectStatus(
    'POST /v1/transfers/internal before KYC -> 403',
    await post('/v1/transfers/internal', {
      asset: 'CKB',
      amount: '0.00000001',
      recipient: { email: SEED_USER_EMAIL },
    }),
    403,
    'KYC_REQUIRED',
  );
  expectStatus(
    'POST /v1/transfers/external before KYC -> 403',
    await post('/v1/transfers/external', {
      asset: 'CKB',
      amount: '1',
      destination: { pubkey: `02${'11'.repeat(32)}` },
    }),
    403,
    'KYC_REQUIRED',
  );
};

const checkUnverifiedUser = async (): Promise<void> => {
  section('kyc: unverified user (gating and webhook processing)');
  const email = env().VERIFY_UNVERIFIED_EMAIL;
  if (email === undefined) {
    skip(
      'action before KYC -> 403 and webhook processing',
      'needs a second real inbox: set VERIFY_UNVERIFIED_EMAIL',
    );
    return;
  }
  const session = await getSession(email);
  if (session.user.kycStatus === 'verified') {
    skip('action before KYC -> 403 and webhook processing', `${email} is already verified`);
    return;
  }
  await checkGating(session);

  const created = await api('POST', '/v1/kyc/session', { token: session.token });
  const kycSession = shape('POST /v1/kyc/session', kycSessionSchema, created);
  check(
    'POST /v1/kyc/session -> 201 with exactly { widgetId, referenceId }',
    created.status === 201 && kycSession !== undefined,
    created,
  );
  if (!kycSession) return;
  const ref = kycSession.referenceId;
  await expectUserKyc(
    'after session: user pending, verification pending',
    session,
    'pending',
    ref,
    'pending',
  );

  await sendSigned('Ongoing webhook', ref, 'Ongoing', true);
  await expectUserKyc(
    'after Ongoing: user pending, verification ongoing',
    session,
    'pending',
    ref,
    'ongoing',
  );

  await sendSigned('Completed webhook with a failed selfie step', ref, 'Completed', false);
  await expectUserKyc(
    'Completed with a failed step -> user failed (Completed is not a pass)',
    session,
    'failed',
    ref,
    'failed',
  );

  await sendSigned('later passing Completed webhook for the same reference', ref, 'Completed', true);
  await expectUserKyc(
    'terminal verification is not reopened -> user stays failed',
    session,
    'failed',
    ref,
    'failed',
  );
  expectStatus(
    'still gated after the failed verification -> 403',
    await api('POST', '/v1/deposits', {
      token: session.token,
      idempotencyKey: newIdempotencyKey(),
      body: { asset: 'CKB', amount: '1' },
    }),
    403,
    'KYC_REQUIRED',
  );
  note(`${email} is left with kycStatus=failed; a new POST /v1/kyc/session resets it to pending`);
};

export const run = async (): Promise<void> => {
  const sessions = await seedSessions();
  const snapshot = await checkSeedUsers(sessions);
  if (await checkWebhookAuth()) await checkSeedUsersUnchanged(sessions, snapshot);
  await checkUnverifiedUser();
};

if (isMain(import.meta.url)) await runScripts([{ name: 'kyc', run }]);
