import { generateKeyPairSync, randomUUID, sign, type KeyObject } from 'node:crypto';
import { z } from 'zod';
import type { AssetSymbol } from '../../src/config/assets.js';
import type { EcPublicKeyJwk } from '../../src/db/schema.js';
import { buildNearbyAuthPreimage } from '../../src/modules/nearby/nearby.crypto.js';
import {
  createdDepositSchema,
  display,
  getBalance,
  getDeposit,
  shape,
  transferSchema,
  units,
} from './lib/api.js';
import { hasFlag } from './lib/args.js';
import { check, expectStatus, isMain, section, skip } from './lib/assert.js';
import { env } from './lib/env.js';
import { api } from './lib/http.js';
import { newIdempotencyKey } from './lib/idempotency.js';
import { runScripts } from './lib/runner.js';
import { cachedSession, getSession, type Session } from './lib/session.js';

const CKB: AssetSymbol = 'CKB';
const NEARBY_AMOUNT = units('0.01', CKB);

const deviceKeySchema = z.object({
  id: z.uuid(),
  label: z.string(),
  fingerprint: z.string(),
});

const settleResponseSchema = z.object({
  transfer: transferSchema,
  receipt: z.object({
    v: z.literal(1),
    t: z.literal('rcpt'),
    ok: z.literal(true),
    txId: z.uuid(),
    h: z.string(),
    a: z.string(),
    m: z.string(),
    paidAt: z.number(),
    proof: z.string().min(16),
  }),
});

const createSignedAuth = (
  privateKey: KeyObject,
  fields: {
    nonce?: string;
    senderUserId: string;
    deviceKeyId: string;
    paymentHash: string;
    asset: AssetSymbol;
    amount: string;
    recipientEmail: string;
    iat?: number;
    exp?: number;
  },
) => {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    v: 1 as const,
    t: 'auth' as const,
    n: fields.nonce ?? randomUUID(),
    u: fields.senderUserId,
    k: fields.deviceKeyId,
    h: fields.paymentHash,
    a: fields.asset,
    m: fields.amount,
    r: fields.recipientEmail,
    iat: fields.iat ?? now,
    exp: fields.exp ?? now + 300,
  };
  const sig = sign('sha256', Buffer.from(buildNearbyAuthPreimage(payload), 'utf8'), {
    key: privateKey,
    dsaEncoding: 'ieee-p1363',
  }).toString('base64url');
  return { ...payload, s: sig };
};

const runNearbyFlow = async (payer: Session, receiver: Session): Promise<void> => {
  section('nearby: device key enrollment');
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const exported = publicKey.export({ format: 'jwk' });
  const publicKeyJwk: EcPublicKeyJwk = {
    kty: 'EC',
    crv: 'P-256',
    x: String(exported.x),
    y: String(exported.y),
  };

  const regRes = await api('POST', '/v1/nearby/device-keys', {
    token: payer.token,
    body: { publicKeyJwk, label: 'Verify CLI device' },
  });
  const key = shape('POST /v1/nearby/device-keys', deviceKeySchema, regRes);
  check('payer enrolls P-256 device key -> 201', regRes.status === 201 && key !== undefined, regRes);
  if (!key) return;

  const regAgainRes = await api('POST', '/v1/nearby/device-keys', {
    token: payer.token,
    body: { publicKeyJwk, label: 'Verify CLI device' },
  });
  const keyAgain = shape('re-enroll same key', deviceKeySchema, regAgainRes);
  check('re-enrolling same JWK is idempotent', regAgainRes.status === 201 && keyAgain?.id === key.id, regAgainRes);

  section('nearby: offline-signed settlement via online receiver');
  const depRes = await api('POST', '/v1/deposits', {
    token: receiver.token,
    idempotencyKey: newIdempotencyKey(),
    body: { asset: CKB, amount: display(NEARBY_AMOUNT, CKB) },
  });
  const deposit = shape('POST /v1/deposits', createdDepositSchema, depRes);
  check('receiver creates open deposit invoice -> 201', depRes.status === 201 && deposit !== undefined, depRes);
  if (!deposit) return;

  const amountStr = display(NEARBY_AMOUNT, CKB);
  const [beforePayer, beforeReceiver] = await Promise.all([
    getBalance(payer.token, CKB),
    getBalance(receiver.token, CKB),
  ]);

  // Tampered amount must fail signature verification
  const validAuth = createSignedAuth(privateKey, {
    senderUserId: payer.user.id,
    deviceKeyId: key.id,
    paymentHash: deposit.paymentHash,
    asset: CKB,
    amount: amountStr,
    recipientEmail: receiver.email,
  });

  expectStatus(
    'tampered amount rejected -> 401 UNAUTHORIZED',
    await api('POST', '/v1/nearby/settle', {
      token: receiver.token,
      idempotencyKey: newIdempotencyKey(),
      body: { ...validAuth, m: '0.02' },
    }),
    401,
    'UNAUTHORIZED',
  );

  const expiredAuth = createSignedAuth(privateKey, {
    senderUserId: payer.user.id,
    deviceKeyId: key.id,
    paymentHash: deposit.paymentHash,
    asset: CKB,
    amount: amountStr,
    recipientEmail: receiver.email,
    iat: Math.floor(Date.now() / 1000) - 400,
    exp: Math.floor(Date.now() / 1000) - 10,
  });
  expectStatus(
    'expired authorization rejected -> 422 INVALID_DESTINATION',
    await api('POST', '/v1/nearby/settle', {
      token: receiver.token,
      idempotencyKey: newIdempotencyKey(),
      body: expiredAuth,
    }),
    422,
    'INVALID_DESTINATION',
  );

  // Settle valid offline authorization
  const settleRes = await api('POST', '/v1/nearby/settle', {
    token: receiver.token,
    idempotencyKey: newIdempotencyKey(),
    body: validAuth,
  });
  const settled = shape('POST /v1/nearby/settle', settleResponseSchema, settleRes);
  check(
    'receiver settles payer offline authorization -> 201 internal succeeded, zero fee, signed receipt',
    settleRes.status === 201 &&
      settled?.transfer.kind === 'internal' &&
      settled.transfer.status === 'succeeded' &&
      settled.transfer.fee === '0' &&
      settled.receipt.txId === settled.transfer.id,
    settleRes,
  );

  // Replay with a new Idempotency-Key must be rejected on nonce uniqueness
  expectStatus(
    'replaying used authorization nonce -> 409/422 rejected',
    await api('POST', '/v1/nearby/settle', {
      token: receiver.token,
      idempotencyKey: newIdempotencyKey(),
      body: validAuth,
    }),
    422,
    'INVALID_DESTINATION',
  );

  const [afterPayer, afterReceiver] = await Promise.all([
    getBalance(payer.token, CKB),
    getBalance(receiver.token, CKB),
  ]);
  check(`payer down exactly ${amountStr} CKB`, beforePayer - afterPayer === NEARBY_AMOUNT, {
    beforePayer,
    afterPayer,
  });
  check(`receiver up exactly ${amountStr} CKB`, afterReceiver - beforeReceiver === NEARBY_AMOUNT, {
    beforeReceiver,
    afterReceiver,
  });

  const paidDeposit = await getDeposit(receiver.token, deposit.id);
  check('deposit invoice marked paid', paidDeposit.status === 'paid' && paidDeposit.paidAt !== null, paidDeposit);

  section('nearby: key revocation');
  const revRes = await api('DELETE', `/v1/nearby/device-keys/${key.id}`, { token: payer.token });
  check('payer revokes device key -> 204', revRes.status === 204, revRes);
};

export const run = async (): Promise<void> => {
  const { SEED_USER_EMAIL, SEED_USER_2_EMAIL } = env();
  const payer = await getSession(SEED_USER_EMAIL);
  const receiver = hasFlag('otp2')
    ? await getSession(SEED_USER_2_EMAIL)
    : await cachedSession(SEED_USER_2_EMAIL);

  if (!receiver) {
    skip('nearby', 'user 2 must be logged in to issue an invoice (npm run login -- --user=2, or pass --otp2)');
    return;
  }

  const balance = await getBalance(payer.token, CKB);
  if (balance < NEARBY_AMOUNT) {
    skip('nearby', `user 1 has ${display(balance, CKB)} CKB; needs >= ${display(NEARBY_AMOUNT, CKB)}`);
    return;
  }

  await runNearbyFlow(payer, receiver);
};

if (isMain(import.meta.url)) await runScripts([{ name: 'nearby', run }]);
