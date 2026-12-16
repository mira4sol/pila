import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AssetSymbol } from '../../src/config/assets.js';
import {
  asAsset,
  createdDepositSchema,
  display,
  getBalance,
  getDeposit,
  listAssets,
  sameJson,
  shape,
  units,
  walletTransactionsSchema,
  type DepositView,
} from './lib/api.js';
import { argList } from './lib/args.js';
import { check, expectStatus, isMain, note, section, skip } from './lib/assert.js';
import { env } from './lib/env.js';
import { api } from './lib/http.js';
import { newIdempotencyKey, replay } from './lib/idempotency.js';
import { payerConfigured, payerGetPayment, payerOutbound, payerSendPayment } from './lib/payer.js';
import { runScripts } from './lib/runner.js';
import { seedSessions, type Session } from './lib/session.js';
import { pollUntil, sleep } from './lib/wait.js';

const DEPOSIT_AMOUNTS: Partial<Record<AssetSymbol, string>> = { CKB: '1.5', cWBTC: '0.001', RUSD: '0.1' };
const PAYER_PAYMENT_TIMEOUT_MS = 180_000;

const postDeposit = (session: Session, body: unknown, idempotencyKey?: string): ReturnType<typeof api> =>
  api('POST', '/v1/deposits', { token: session.token, body, ...(idempotencyKey ? { idempotencyKey } : {}) });

const checkValidation = async (session: Session, other: Session): Promise<void> => {
  section('deposits: validation and auth');
  expectStatus(
    'no JWT -> 401',
    await api('POST', '/v1/deposits', {
      idempotencyKey: newIdempotencyKey(),
      body: { asset: 'CKB', amount: '1' },
    }),
    401,
    'UNAUTHORIZED',
  );
  expectStatus(
    'missing Idempotency-Key -> 400',
    await postDeposit(session, { asset: 'CKB', amount: '1' }),
    400,
    'IDEMPOTENCY_KEY_REQUIRED',
  );
  expectStatus(
    'unsupported asset -> 400',
    await postDeposit(session, { asset: 'DOGE', amount: '1' }, newIdempotencyKey()),
    400,
    'VALIDATION_ERROR',
  );
  const badAmounts: [string, unknown][] = [
    ['non-numeric', 'abc'],
    ['negative', '-1'],
    ['zero', '0'],
    ['more than 8 decimals', '0.000000001'],
    ['JSON number instead of string', 1],
  ];
  for (const [label, amount] of badAmounts) {
    expectStatus(
      `bad amount (${label}) -> 400`,
      await postDeposit(session, { asset: 'CKB', amount }, newIdempotencyKey()),
      400,
      'VALIDATION_ERROR',
    );
  }
  expectStatus(
    'GET /v1/deposits/<not a uuid> -> 400',
    await api('GET', '/v1/deposits/nope', { token: session.token }),
    400,
    'VALIDATION_ERROR',
  );
  expectStatus(
    'GET /v1/deposits/<unknown id> -> 404',
    await api('GET', `/v1/deposits/${randomUUID()}`, { token: other.token }),
    404,
    'NOT_FOUND',
  );
};

const createDeposit = async (
  session: Session,
  other: Session,
  asset: AssetSymbol,
  amount: string,
): Promise<DepositView | undefined> => {
  const key = newIdempotencyKey();
  const body = { asset, amount };
  const created = await postDeposit(session, body, key);
  const deposit = shape(`POST /v1/deposits ${asset}`, createdDepositSchema, created);
  check(
    `create ${amount} ${asset} deposit -> 201 with invoice and QR data URL`,
    created.status === 201 &&
      deposit !== undefined &&
      deposit.status === 'open' &&
      deposit.asset === asset &&
      units(deposit.amount, asset) === units(amount, asset) &&
      deposit.invoice.startsWith('fibt') &&
      deposit.qrData.startsWith('data:image/png;base64,'),
    created,
  );
  if (!deposit) return undefined;

  const replayed = await replay('POST', '/v1/deposits', { token: session.token, idempotencyKey: key, body });
  check(
    'same key + same body -> same response (same id) with Idempotency-Replayed',
    replayed.status === 201 &&
      replayed.headers.get('idempotency-replayed') === 'true' &&
      sameJson(replayed.body, created.body),
    { status: replayed.status, replayedHeader: replayed.headers.get('idempotency-replayed') },
  );
  expectStatus(
    'same key + different body -> 422',
    await postDeposit(session, { asset, amount: display(units(amount, asset) * 2n, asset) }, key),
    422,
    'IDEMPOTENCY_KEY_REUSED',
  );
  expectStatus(
    'another user cannot read this deposit -> 404',
    await api('GET', `/v1/deposits/${deposit.id}`, { token: other.token }),
    404,
    'NOT_FOUND',
  );
  return deposit;
};

/** Returns true once the payer node reports Success; false means "fall back to a manual payment". */
const payWithPayer = async (deposit: DepositView, asset: AssetSymbol): Promise<boolean> => {
  if (!payerConfigured()) return false;
  const amount = units(deposit.amount, asset);
  try {
    const outbound = await payerOutbound(asset);
    if (outbound < amount) {
      note(
        `payer has ${display(outbound, asset)} ${asset} outbound in ready channels; cannot pay ${deposit.amount}`,
      );
      return false;
    }
    const sent = await payerSendPayment(deposit.invoice);
    note(`payer sent payment ${sent.paymentHash} (${sent.status}); polling get_payment`);
    const result = await pollUntil(
      () => payerGetPayment(sent.paymentHash),
      (payment) => payment.status === 'Success' || payment.status === 'Failed',
      { timeoutMs: PAYER_PAYMENT_TIMEOUT_MS, intervalMs: 2000 },
    );
    if (result.done && result.value.status === 'Success') {
      check(`payer paid the ${asset} invoice (get_payment Success)`, true);
      return true;
    }
    note(
      `payer payment did not succeed: ${result.value?.status ?? 'unknown'} ${result.value?.failedError ?? ''}`,
    );
    return false;
  } catch (err) {
    note(`payer could not pay: ${err instanceof Error ? err.message : 'error'}`);
    return false;
  }
};

const printManualPayment = (deposit: DepositView, asset: AssetSymbol): void => {
  const seconds = env().VERIFY_DEPOSIT_TIMEOUT_SECONDS;
  console.log('\n   >>>>>>>>>>>>>>>> MANUAL PAYMENT REQUIRED <<<<<<<<<<<<<<<<');
  console.log(`   >> Pay ${deposit.amount} ${asset} from a Fiber testnet node with a route to ours.`);
  console.log(`   >> payment hash: ${deposit.paymentHash}`);
  console.log(`   >> invoice: ${deposit.invoice}`);
  console.log(`   >> waiting up to ${seconds}s (VERIFY_DEPOSIT_TIMEOUT_SECONDS)...\n`);
};

const countDepositEntries = async (
  session: Session,
  asset: AssetSymbol,
  paymentHash: string,
): Promise<number> => {
  const res = await api('GET', `/v1/wallet/transactions?asset=${asset}&limit=100`, { token: session.token });
  const parsed = shape('GET /v1/wallet/transactions', walletTransactionsSchema, res);
  const referenceSchema = z.object({ kind: z.literal('deposit'), paymentHash: z.string() });
  return (parsed?.transactions ?? []).filter((tx) => {
    const ref = referenceSchema.safeParse(tx.reference);
    return ref.success && ref.data.paymentHash === paymentHash;
  }).length;
};

const settleDeposit = async (
  session: Session,
  deposit: DepositView,
  asset: AssetSymbol,
  before: bigint,
): Promise<void> => {
  const paidByPayer = await payWithPayer(deposit, asset);
  if (!paidByPayer) printManualPayment(deposit, asset);

  const timeoutMs = paidByPayer ? 120_000 : env().VERIFY_DEPOSIT_TIMEOUT_SECONDS * 1000;
  const result = await pollUntil(
    () => getDeposit(session.token, deposit.id),
    (view) => view.status !== 'open',
    { timeoutMs, intervalMs: 3000 },
  );
  const final = result.value;
  if (
    !check(
      `${asset} deposit reaches status paid`,
      result.done && final?.status === 'paid' && final.paidAt !== null,
      final,
    )
  ) {
    return;
  }

  const amount = units(deposit.amount, asset);
  const after = await getBalance(session.token, asset);
  check(`${asset} balance increased by exactly ${deposit.amount}`, after - before === amount, {
    before: before.toString(),
    after: after.toString(),
    expectedDelta: amount.toString(),
  });

  const settleMs = 2 * env().WORKER_POLL_INTERVAL_MS + 1000;
  note(`waiting ${settleMs}ms (2 worker poll intervals) to confirm the deposit is not credited again`);
  await sleep(settleMs);
  const later = await getBalance(session.token, asset);
  check(`${asset} credited exactly once (balance unchanged after 2 more polls)`, later === after, {
    after: after.toString(),
    later: later.toString(),
  });
  check(
    `${asset} wallet history has exactly one deposit entry for this payment hash`,
    (await countDepositEntries(session, asset, deposit.paymentHash)) === 1,
  );
};

export const run = async (): Promise<void> => {
  const [first, second] = await seedSessions();
  await checkValidation(first, second);

  const skipAssets = new Set(argList('skip-assets').map((symbol) => symbol.toLowerCase()));
  for (const { symbol } of await listAssets()) {
    section(`deposits: ${symbol}`);
    const amount = DEPOSIT_AMOUNTS[asAsset(symbol)];
    if (skipAssets.has(symbol.toLowerCase())) {
      skip(`${symbol} deposit`, '--skip-assets');
      continue;
    }
    if (amount === undefined) {
      skip(`${symbol} deposit`, 'no test amount configured in deposits.ts');
      continue;
    }
    const asset = asAsset(symbol);
    const before = await getBalance(first.token, asset);
    const deposit = await createDeposit(first, second, asset, amount);
    if (deposit) await settleDeposit(first, deposit, asset, before);
  }
};

if (isMain(import.meta.url)) await runScripts([{ name: 'deposits', run }]);
