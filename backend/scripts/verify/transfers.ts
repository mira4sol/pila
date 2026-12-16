import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AssetSymbol } from '../../src/config/assets.js';
import {
  asAsset,
  createdDepositSchema,
  display,
  getBalance,
  getTransfer,
  listAssets,
  sameJson,
  shape,
  transferSchema,
  units,
  type TransferView,
} from './lib/api.js';
import { check, expectStatus, isMain, note, section, skip } from './lib/assert.js';
import { api, type ApiResponse } from './lib/http.js';
import { newIdempotencyKey, replay } from './lib/idempotency.js';
import {
  payerCancelInvoice,
  payerConfigured,
  payerInvoiceStatus,
  payerNewInvoice,
  payerParsePayee,
  type PayerInvoice,
} from './lib/payer.js';
import { runScripts } from './lib/runner.js';
import { seedSessions, type Session } from './lib/session.js';
import { pollUntil, sleep } from './lib/wait.js';

const CKB: AssetSymbol = 'CKB';
const HAPPY_AMOUNT = units('0.1', CKB);
const EXTERNAL_AMOUNT = units('1', CKB);
const CONCURRENT_REQUESTS = 8;
const TRANSFER_SETTLE_TIMEOUT_MS = 180_000;

const post = (
  path: string,
  session: Session | undefined,
  body: unknown,
  key?: string,
): Promise<ApiResponse> =>
  api('POST', path, {
    ...(session ? { token: session.token } : {}),
    ...(key === undefined ? {} : { idempotencyKey: key }),
    body,
  });

const internal = (session: Session, body: unknown, key = newIdempotencyKey()): Promise<ApiResponse> =>
  post('/v1/transfers/internal', session, body, key);

const external = (session: Session, body: unknown, key = newIdempotencyKey()): Promise<ApiResponse> =>
  post('/v1/transfers/external', session, body, key);

const ckbBody = (amount: bigint, recipient: Session): Record<string, unknown> => ({
  asset: CKB,
  amount: display(amount, CKB),
  recipient: { email: recipient.email },
});

const bothBalances = async (a: Session, b: Session, asset: AssetSymbol = CKB): Promise<[bigint, bigint]> => [
  await getBalance(a.token, asset),
  await getBalance(b.token, asset),
];

const balanceDetails = (expected: [bigint, bigint], actual: [bigint, bigint]): Record<string, string> => ({
  expected: expected.map(String).join(' / '),
  actual: actual.map(String).join(' / '),
});

const checkBalances = async (
  name: string,
  a: Session,
  b: Session,
  expected: [bigint, bigint],
): Promise<void> => {
  const actual = await bothBalances(a, b);
  check(name, actual[0] === expected[0] && actual[1] === expected[1], balanceDetails(expected, actual));
};

const checkInternalValidation = async (first: Session, second: Session): Promise<void> => {
  section('transfers: internal validation');
  expectStatus(
    'no JWT -> 401',
    await post('/v1/transfers/internal', undefined, ckbBody(1n, second), newIdempotencyKey()),
    401,
    'UNAUTHORIZED',
  );
  expectStatus(
    'missing Idempotency-Key -> 400',
    await post('/v1/transfers/internal', first, ckbBody(1n, second)),
    400,
    'IDEMPOTENCY_KEY_REQUIRED',
  );
  expectStatus(
    'transfer to yourself (email) -> 422',
    await internal(first, ckbBody(1n, first)),
    422,
    'INVALID_DESTINATION',
  );
  expectStatus(
    'transfer to yourself (userId) -> 422',
    await internal(first, { asset: CKB, amount: '0.00000001', recipient: { userId: first.user.id } }),
    422,
    'INVALID_DESTINATION',
  );
  expectStatus(
    'unknown recipient email -> 404',
    await internal(first, {
      asset: CKB,
      amount: '0.00000001',
      recipient: { email: `nobody-${randomUUID()}@example.com` },
    }),
    404,
    'NOT_FOUND',
  );
  expectStatus(
    'unknown recipient userId -> 404',
    await internal(first, { asset: CKB, amount: '0.00000001', recipient: { userId: randomUUID() } }),
    404,
    'NOT_FOUND',
  );
  expectStatus(
    'recipient with both email and userId -> 400',
    await internal(first, {
      asset: CKB,
      amount: '1',
      recipient: { email: second.email, userId: second.user.id },
    }),
    400,
    'VALIDATION_ERROR',
  );
  expectStatus('zero amount -> 400', await internal(first, ckbBody(0n, second)), 400, 'VALIDATION_ERROR');

  const before = await bothBalances(first, second);
  expectStatus(
    'amount above balance -> 422',
    await internal(first, ckbBody(before[0] + 1n, second)),
    422,
    'INSUFFICIENT_FUNDS',
  );
  await checkBalances('no balance change after the rejected transfers', first, second, before);
};

const checkInternalHappyPath = async (first: Session, second: Session): Promise<void> => {
  section('transfers: internal happy path and idempotency');
  const [b1, b2] = await bothBalances(first, second);
  if (b1 < HAPPY_AMOUNT) {
    skip('internal transfer happy path', `user 1 has ${display(b1, CKB)} CKB; run verify:deposits first`);
    return;
  }
  const key = newIdempotencyKey();
  const body = ckbBody(HAPPY_AMOUNT, second);
  const res = await internal(first, body, key);
  const transfer = shape('POST /v1/transfers/internal', transferSchema, res);
  check(
    `user1 -> user2 ${display(HAPPY_AMOUNT, CKB)} CKB by email -> 201 succeeded`,
    res.status === 201 &&
      transfer?.status === 'succeeded' &&
      transfer.kind === 'internal' &&
      transfer.direction === 'sent' &&
      transfer.recipientUserId === second.user.id,
    res,
  );
  const expected: [bigint, bigint] = [b1 - HAPPY_AMOUNT, b2 + HAPPY_AMOUNT];
  await checkBalances(
    'sender decreased and recipient increased by exactly the amount',
    first,
    second,
    expected,
  );

  const replayed = await replay('POST', '/v1/transfers/internal', {
    token: first.token,
    idempotencyKey: key,
    body,
  });
  check(
    'same key again -> identical response with Idempotency-Replayed',
    replayed.status === 201 &&
      replayed.headers.get('idempotency-replayed') === 'true' &&
      sameJson(replayed.body, res.body),
    { status: replayed.status, body: replayed.body },
  );
  expectStatus(
    'same key + different body -> 422',
    await internal(first, ckbBody(HAPPY_AMOUNT + 1n, second), key),
    422,
    'IDEMPOTENCY_KEY_REUSED',
  );
  await checkBalances('balances changed only once', first, second, expected);
  if (!transfer) return;

  const seen = await api('GET', `/v1/transfers/${transfer.id}`, { token: second.token });
  const view = shape('GET /v1/transfers/:id (recipient)', transferSchema, seen);
  check(
    'recipient sees it as received, without destination',
    seen.status === 200 && view?.direction === 'received' && view.destination === null,
    seen,
  );
  const list = shape(
    'GET /v1/transfers',
    z.object({ transfers: z.array(transferSchema) }),
    await api('GET', '/v1/transfers?limit=20', { token: second.token }),
  );
  check(
    'recipient list includes the transfer',
    list?.transfers.some((item) => item.id === transfer.id) === true,
  );
  expectStatus(
    'GET /v1/transfers/<unknown id> -> 404',
    await api('GET', `/v1/transfers/${randomUUID()}`, { token: first.token }),
    404,
    'NOT_FOUND',
  );
};

const checkConcurrency = async (first: Session, second: Session): Promise<void> => {
  section(`transfers: ${CONCURRENT_REQUESTS} concurrent internal transfers`);
  const [b1, b2] = await bothBalances(first, second);
  if (b1 < 5n) {
    skip('concurrent transfers', 'user 1 has no CKB; run verify:deposits first');
    return;
  }
  const amount = (b1 + 4n) / 5n;
  const responses = await Promise.all(
    Array.from({ length: CONCURRENT_REQUESTS }, () => internal(first, ckbBody(amount, second))),
  );
  const successes = responses.filter((res) => res.status === 201).length;
  const rejected = responses.filter((res) => res.status === 422).length;
  const expectedSuccesses = Number(b1 / amount);
  check(
    `every request is 201 or 422 (got ${successes} x 201, ${rejected} x 422)`,
    successes + rejected === CONCURRENT_REQUESTS,
    responses
      .filter((res) => res.status !== 201 && res.status !== 422)
      .map((res) => ({ status: res.status, body: res.body })),
  );
  check(`exactly floor(B / amount) = ${expectedSuccesses} succeeded`, successes === expectedSuccesses, {
    balance: b1.toString(),
    amount: amount.toString(),
    successes,
  });
  const moved = BigInt(successes) * amount;
  const after = await bothBalances(first, second);
  check(
    'sender balance = B - successes x amount and never negative',
    after[0] === b1 - moved && after[0] >= 0n,
    balanceDetails([b1 - moved, b2 + moved], after),
  );
  check(
    'recipient increased by the same total',
    after[1] === b2 + moved,
    balanceDetails([b1 - moved, b2 + moved], after),
  );

  if (moved === 0n) return;
  const back = await internal(second, ckbBody(moved, first));
  check('restore: user2 sends the moved total back -> 201', back.status === 201, back);
  await checkBalances('balances restored to their values before the concurrency test', first, second, [
    b1,
    b2,
  ]);
};

const waitForFinal = async (session: Session, id: string): Promise<TransferView | undefined> => {
  const result = await pollUntil(
    () => getTransfer(session.token, id),
    (transfer) => transfer.status !== 'pending',
    { timeoutMs: TRANSFER_SETTLE_TIMEOUT_MS, intervalMs: 2000 },
  );
  if (!result.done) note(`transfer ${id} still pending after ${TRANSFER_SETTLE_TIMEOUT_MS / 1000}s`);
  return result.value;
};

const ownDepositInvoice = async (session: Session): Promise<string | undefined> => {
  const res = await post('/v1/deposits', session, { asset: CKB, amount: '0.01' }, newIdempotencyKey());
  const deposit = shape('POST /v1/deposits (own invoice)', createdDepositSchema, res);
  if (res.status !== 201 || !deposit) {
    check('create an own deposit invoice for the self-payment checks', false, res);
    return undefined;
  }
  return deposit.invoice;
};

const checkExternalValidation = async (first: Session): Promise<string | undefined> => {
  section('transfers: external validation (no payer needed)');
  const before = await getBalance(first.token, CKB);
  expectStatus(
    'unparseable invoice -> 422',
    await external(first, { asset: CKB, destination: { invoice: 'fibt1notaninvoice' } }),
    422,
    'INVALID_DESTINATION',
  );
  expectStatus(
    'keysend without amount -> 400',
    await external(first, { asset: CKB, destination: { pubkey: `02${'11'.repeat(32)}` } }),
    400,
    'VALIDATION_ERROR',
  );
  expectStatus(
    'malformed pubkey -> 400',
    await external(first, { asset: CKB, amount: '1', destination: { pubkey: '02abc' } }),
    400,
    'VALIDATION_ERROR',
  );
  const own = await ownDepositInvoice(first);
  if (own !== undefined) {
    expectStatus(
      'paying one of our own deposit invoices -> 422',
      await external(first, { asset: CKB, destination: { invoice: own } }),
      422,
      'INVALID_DESTINATION',
    );
  }
  check('balance unchanged by rejected external transfers', (await getBalance(first.token, CKB)) === before);
  return own;
};

const newCkbInvoice = (expirySeconds: number): Promise<PayerInvoice> =>
  payerNewInvoice({ asset: CKB, amount: EXTERNAL_AMOUNT, expirySeconds, description: 'pila verify' });

const checkExternalSuccess = async (first: Session): Promise<void> => {
  const invoice = await newCkbInvoice(600);
  const before = await getBalance(first.token, CKB);
  const key = newIdempotencyKey();
  const body = { asset: CKB, destination: { invoice: invoice.invoice } };
  const res = await external(first, body, key);
  const transfer = shape('POST /v1/transfers/external', transferSchema, res);
  check('pay a payer invoice (1 CKB) -> 202', res.status === 202 && transfer?.kind === 'external', res);
  if (!transfer) return;

  const replayed = await replay('POST', '/v1/transfers/external', {
    token: first.token,
    idempotencyKey: key,
    body,
  });
  check(
    'same key again -> replayed, same transfer id',
    replayed.status === 202 &&
      replayed.headers.get('idempotency-replayed') === 'true' &&
      sameJson(replayed.body, res.body),
    { status: replayed.status },
  );
  expectStatus('same invoice with a new key -> 409', await external(first, body), 409, 'CONFLICT');

  const final = await waitForFinal(first, transfer.id);
  const succeeded = check('external transfer ends succeeded', final?.status === 'succeeded', final);
  if (!succeeded || !final) return;
  const fee = units(final.fee, CKB);
  const reserve = units(final.feeReserve, CKB);
  check(`fee ${final.fee} <= feeReserve ${final.feeReserve}`, fee <= reserve);
  const after = await getBalance(first.token, CKB);
  check('balance decreased by exactly amount + fee', after === before - EXTERNAL_AMOUNT - fee, {
    before: before.toString(),
    after: after.toString(),
    amount: EXTERNAL_AMOUNT.toString(),
    fee: fee.toString(),
  });
  check('payer invoice is Paid', (await payerInvoiceStatus(invoice.paymentHash)) === 'Paid');
};

const checkExternalRejections = async (
  first: Session,
  otherAsset: AssetSymbol | undefined,
): Promise<void> => {
  const invoice = await newCkbInvoice(600);
  const before = [
    await getBalance(first.token, CKB),
    otherAsset ? await getBalance(first.token, otherAsset) : 0n,
  ];
  if (otherAsset) {
    expectStatus(
      `CKB invoice paid as ${otherAsset} -> 422`,
      await external(first, { asset: otherAsset, destination: { invoice: invoice.invoice } }),
      422,
      'INVALID_DESTINATION',
    );
  } else {
    skip('invoice for a different asset -> 422', 'only one asset is configured');
  }
  expectStatus(
    'amount different from the invoice amount -> 422',
    await external(first, {
      asset: CKB,
      amount: display(EXTERNAL_AMOUNT * 2n, CKB),
      destination: { invoice: invoice.invoice },
    }),
    422,
    'INVALID_DESTINATION',
  );
  const expiring = await newCkbInvoice(1);
  await sleep(3000);
  expectStatus(
    'expired invoice -> 422',
    await external(first, { asset: CKB, destination: { invoice: expiring.invoice } }),
    422,
    'INVALID_DESTINATION',
  );
  const after = [
    await getBalance(first.token, CKB),
    otherAsset ? await getBalance(first.token, otherAsset) : 0n,
  ];
  check('no balance change after the rejected payments', after[0] === before[0] && after[1] === before[1], {
    before: before.map(String),
    after: after.map(String),
  });
};

const checkExternalFailure = async (first: Session): Promise<void> => {
  const invoice = await newCkbInvoice(600);
  const cancelled = await payerCancelInvoice(invoice.paymentHash);
  note(`payer cancelled its invoice (status ${cancelled})`);
  const before = await getBalance(first.token, CKB);
  const res = await external(first, { asset: CKB, destination: { invoice: invoice.invoice } });
  const transfer = shape('POST /v1/transfers/external (cancelled invoice)', transferSchema, res);
  check(
    'pay a cancelled invoice -> 202 (passes validation)',
    res.status === 202 && transfer !== undefined,
    res,
  );
  if (!transfer) return;
  const final = await waitForFinal(first, transfer.id);
  check(
    'transfer ends failed with a reason',
    final?.status === 'failed' && final.failureReason !== null,
    final,
  );
  const after = await getBalance(first.token, CKB);
  check('reservation reversed: balance back to exactly its prior value', after === before, {
    before: before.toString(),
    after: after.toString(),
  });
};

const checkKeysendToSelf = async (first: Session, ownInvoice: string | undefined): Promise<void> => {
  if (ownInvoice === undefined) {
    skip('keysend to our own node -> 422', 'no own deposit invoice to read our pubkey from');
    return;
  }
  const pubkey = await payerParsePayee(ownInvoice);
  if (pubkey === undefined) {
    skip('keysend to our own node -> 422', 'own invoice has no payee_public_key attribute');
    return;
  }
  expectStatus(
    'keysend to our own node pubkey -> 422',
    await external(first, { asset: CKB, amount: '0.01', destination: { pubkey } }),
    422,
    'INVALID_DESTINATION',
  );
};

const checkExternalWithPayer = async (first: Session, ownInvoice: string | undefined): Promise<void> => {
  section('transfers: external payments via the payer node');
  if (!payerConfigured()) {
    skip(
      'external payment success, failure, expiry, asset mismatch and keysend-to-self',
      'PAYER_FIBER_RPC_URL not set',
    );
    return;
  }
  const balance = await getBalance(first.token, CKB);
  if (balance < EXTERNAL_AMOUNT * 3n) {
    skip(
      'external payments',
      `user 1 has ${display(balance, CKB)} CKB; needs >= ${display(EXTERNAL_AMOUNT * 3n, CKB)}`,
    );
    return;
  }
  const otherAsset = (await listAssets())
    .map((asset) => asAsset(asset.symbol))
    .find((symbol) => symbol !== CKB);
  await checkExternalSuccess(first);
  await checkExternalRejections(first, otherAsset);
  await checkExternalFailure(first);
  await checkKeysendToSelf(first, ownInvoice);
};

export const run = async (): Promise<void> => {
  const [first, second] = await seedSessions();
  await checkInternalValidation(first, second);
  await checkInternalHappyPath(first, second);
  const ownInvoice = await checkExternalValidation(first);
  await checkExternalWithPayer(first, ownInvoice);
  await checkConcurrency(first, second);
};

if (isMain(import.meta.url)) await runScripts([{ name: 'transfers', run }]);
