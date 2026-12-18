import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { balancesSchema, shape, walletTransactionsSchema } from './lib/api.js';
import { check, expectStatus, isMain, section } from './lib/assert.js';
import { api } from './lib/http.js';
import { runScripts } from './lib/runner.js';
import { seedSessions } from './lib/session.js';

const faucetAssetStatusSchema = z.object({
  asset: z.enum(['SUSD', 'CKB']),
  name: z.string(),
  amount: z.string(),
  baseUnits: z.string(),
  available: z.boolean(),
  lastClaimedAt: z.string().nullable(),
  nextAvailableAt: z.string().nullable(),
  remainingSeconds: z.number().int().min(0),
});

const faucetStatusSchema = z.object({
  network: z.literal('testnet'),
  cooldownSeconds: z.literal(3600),
  assets: z.array(faucetAssetStatusSchema),
});

const faucetClaimSchema = z.object({
  id: z.uuid(),
  asset: z.enum(['SUSD', 'CKB']),
  amount: z.string(),
  baseUnits: z.string(),
  ledgerTransactionId: z.uuid(),
  createdAt: z.string(),
});

const claimResponseSchema = z.object({
  claim: faucetClaimSchema,
  nextAvailableAt: z.string(),
  cooldownSeconds: z.literal(3600),
  balance: z.object({
    asset: z.string(),
    amount: z.string(),
    baseUnits: z.string(),
  }),
});

const claimsListSchema = z.object({
  claims: z.array(faucetClaimSchema),
});

const balanceOf = (balances: { asset: string; baseUnits: string }[], asset: string): bigint =>
  BigInt(balances.find((row) => row.asset === asset)?.baseUnits ?? '0');

export const run = async (): Promise<void> => {
  const [session] = await seedSessions();

  section('faucet: auth and validation');
  expectStatus('GET /v1/faucet without token -> 401', await api('GET', '/v1/faucet'), 401, 'UNAUTHORIZED');
  expectStatus(
    'POST /v1/faucet/claim without token -> 401',
    await api('POST', '/v1/faucet/claim', { body: { asset: 'CKB' } }),
    401,
    'UNAUTHORIZED',
  );
  expectStatus(
    'POST /v1/faucet/claim without Idempotency-Key -> 400',
    await api('POST', '/v1/faucet/claim', { token: session.token, body: { asset: 'CKB' } }),
    400,
    'IDEMPOTENCY_KEY_REQUIRED',
  );
  expectStatus(
    'POST /v1/faucet/claim with unsupported asset RUSD -> 400',
    await api('POST', '/v1/faucet/claim', {
      token: session.token,
      idempotencyKey: randomUUID(),
      body: { asset: 'RUSD' },
    }),
    400,
    'VALIDATION_ERROR',
  );

  section('faucet: status & independent per-token cooldowns');
  const statusRes = await api('GET', '/v1/faucet', { token: session.token });
  const status = shape('GET /v1/faucet', faucetStatusSchema, statusRes);
  check('GET /v1/faucet -> 200 with SUSD and CKB', statusRes.status === 200 && status?.assets.length === 2);

  const beforeBalRes = await api('GET', '/v1/wallet/balances', { token: session.token });
  const beforeBalances = shape('GET /v1/wallet/balances', balancesSchema, beforeBalRes)?.balances ?? [];

  const susdBefore = balanceOf(beforeBalances, 'SUSD');
  const ckbBefore = balanceOf(beforeBalances, 'CKB');

  const susdStatus = status?.assets.find((a) => a.asset === 'SUSD');
  if (susdStatus?.available) {
    const susdKey = randomUUID();
    const susdClaimRes = await api('POST', '/v1/faucet/claim', {
      token: session.token,
      idempotencyKey: susdKey,
      body: { asset: 'SUSD' },
    });
    const susdClaim = shape('POST /v1/faucet/claim (SUSD)', claimResponseSchema, susdClaimRes);
    check(
      'POST /v1/faucet/claim SUSD -> 201 crediting 5 SUSD',
      susdClaimRes.status === 201 &&
        susdClaim?.claim.amount === '5' &&
        BigInt(susdClaim.balance.baseUnits) === susdBefore + 500_000_000n,
      susdClaimRes.body,
    );

    const replayRes = await api('POST', '/v1/faucet/claim', {
      token: session.token,
      idempotencyKey: susdKey,
      body: { asset: 'SUSD' },
    });
    check(
      'Idempotency replay returns 201 with same claim id',
      replayRes.status === 201 &&
        replayRes.headers.get('idempotency-replayed') === 'true' &&
        (replayRes.body as { claim?: { id?: string } } | null)?.claim?.id === susdClaim?.claim.id,
      replayRes.body,
    );

    expectStatus(
      'Immediate second SUSD claim -> 429 RATE_LIMITED',
      await api('POST', '/v1/faucet/claim', {
        token: session.token,
        idempotencyKey: randomUUID(),
        body: { asset: 'SUSD' },
      }),
      429,
      'RATE_LIMITED',
    );
  }

  const ckbStatus = status?.assets.find((a) => a.asset === 'CKB');
  if (ckbStatus?.available) {
    const ckbClaimRes = await api('POST', '/v1/faucet/claim', {
      token: session.token,
      idempotencyKey: randomUUID(),
      body: { asset: 'CKB' },
    });
    const ckbClaim = shape('POST /v1/faucet/claim (CKB)', claimResponseSchema, ckbClaimRes);
    check(
      'POST /v1/faucet/claim CKB right after SUSD -> 201 crediting 100 CKB',
      ckbClaimRes.status === 201 &&
        ckbClaim?.claim.amount === '100' &&
        BigInt(ckbClaim.balance.baseUnits) === ckbBefore + 10_000_000_000n,
      ckbClaimRes.body,
    );

    expectStatus(
      'Immediate second CKB claim -> 429 RATE_LIMITED',
      await api('POST', '/v1/faucet/claim', {
        token: session.token,
        idempotencyKey: randomUUID(),
        body: { asset: 'CKB' },
      }),
      429,
      'RATE_LIMITED',
    );
  }

  section('faucet: claims & ledger transaction records');
  const claimsRes = await api('GET', '/v1/faucet/claims?limit=20', { token: session.token });
  const claimsList = shape('GET /v1/faucet/claims', claimsListSchema, claimsRes);
  check(
    'GET /v1/faucet/claims -> 200 with recorded claims',
    claimsRes.status === 200 && (claimsList?.claims.length ?? 0) > 0,
    claimsRes.body,
  );

  const txRes = await api('GET', '/v1/wallet/transactions?limit=50', { token: session.token });
  const txPage = shape('GET /v1/wallet/transactions', walletTransactionsSchema, txRes);
  check(
    'GET /v1/wallet/transactions includes faucet entries',
    txRes.status === 200 && Boolean(txPage?.transactions.some((tx) => tx.type === 'faucet' && tx.direction === 'in')),
    txRes.body,
  );
};

if (isMain(import.meta.url)) await runScripts([{ name: 'faucet', run }]);
