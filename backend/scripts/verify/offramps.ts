import { createHmac, randomBytes, randomInt } from 'node:crypto';
import { z } from 'zod';
import { getBalance, recipientSchema, shape, units, type RecipientView } from './lib/api.js';
import { check, expectStatus, isMain, note, section, skip } from './lib/assert.js';
import { env } from './lib/env.js';
import { api, type ApiResponse } from './lib/http.js';
import { newIdempotencyKey, replay } from './lib/idempotency.js';
import { runScripts } from './lib/runner.js';
import { seedSessions, type Session } from './lib/session.js';
import { pollUntil } from './lib/wait.js';

/** A $1 stablecoin, so each payout is exactly the $1 minimum. */
const ASSET = 'SUSD';
const PAYOUT = '1';

/** Anchor sandbox account that resolves by name enquiry (Access Bank). */
const NG_BANK_CODE = '000014';
const NG_ACCOUNT = '0000000010';
const ACH_ROUTING = '021000021';
const WIRE_ROUTING = '026009593';

const banksSchema = z.object({
  country: z.literal('NG'),
  banks: z.array(z.strictObject({ code: z.string(), name: z.string(), cbnCode: z.string().nullable() })),
});

const resolvedSchema = z.strictObject({
  accountName: z.string().min(1),
  accountNumber: z.string(),
  bankCode: z.string(),
  bankName: z.string(),
});

const pricingShape = {
  asset: z.string(),
  amount: z.string(),
  rail: z.enum(['nip', 'ach', 'wire']),
  fiat: z.strictObject({ currency: z.enum(['NGN', 'USD']), amount: z.string() }),
  usdValue: z.string(),
  ngnValue: z.string().nullable(),
  rates: z.strictObject({ assetUsd: z.string(), usdNgn: z.string().nullable() }),
};

const quoteSchema = z.strictObject({
  ...pricingShape,
  minimumUsd: z.string(),
  recipient: z.strictObject({ id: z.uuid(), nickname: z.string(), country: z.enum(['NG', 'US']) }),
});

const offrampSchema = z.strictObject({
  id: z.uuid(),
  status: z.enum(['pending', 'processing', 'completed', 'failed', 'reversed']),
  ...pricingShape,
  recipient: z.strictObject({
    id: z.uuid(),
    nickname: z.string(),
    country: z.enum(['NG', 'US']),
    accountName: z.string(),
    accountNumber: z.string(),
    bankName: z.string(),
    bankCode: z.string().nullable(),
    routingNumber: z.string().nullable(),
  }),
  reference: z.string().regex(/^pila[0-9a-f]{32}$/),
  providerStatus: z.string().nullable(),
  failureReason: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  completedAt: z.string().nullable(),
});
type OfframpView = z.infer<typeof offrampSchema>;

const RUN = randomBytes(3).toString('hex');
const digits = (length: number): string =>
  Array.from({ length }, (_, i) => String(i === 0 ? randomInt(1, 10) : randomInt(0, 10))).join('');

const address = { line1: '350 Fifth Avenue', city: 'New York', state: 'NY', postalCode: '10118' };

interface Recipients {
  ng: RecipientView;
  ach: RecipientView;
  wire: RecipientView;
  both: RecipientView;
}

// ---- Banks ----

const checkBanks = async (session: Session): Promise<void> => {
  section('offramps: Nigerian bank list and name enquiry');
  const res = await api('GET', '/v1/banks/ng', { token: session.token });
  const list = shape('GET /v1/banks/ng', banksSchema, res);
  const banks = list?.banks ?? [];
  check(
    `GET /v1/banks/ng -> 200 with ${banks.length} banks`,
    res.status === 200 && banks.length > 100,
    res.status,
  );
  check(
    'every bank has a 5-6 digit NIP code and a name',
    banks.every((b) => /^\d{5,6}$/.test(b.code) && b.name.length > 0),
    banks.find((b) => !/^\d{5,6}$/.test(b.code)),
  );
  check(
    'list contains ACCESS BANK (000014) and GTBANK PLC (000013)',
    banks.some((b) => b.code === '000014' && b.name === 'ACCESS BANK') &&
      banks.some((b) => b.code === '000013' && b.name === 'GTBANK PLC'),
  );
  check(
    'list is sorted by name',
    banks.every((b, i) => i === 0 || (banks[i - 1]?.name ?? '').localeCompare(b.name) <= 0),
  );
  expectStatus(
    'GET /v1/banks/ng without a token -> 401',
    await api('GET', '/v1/banks/ng'),
    401,
    'UNAUTHORIZED',
  );

  const resolveRes = await api(
    'GET',
    `/v1/banks/ng/resolve?bankCode=${NG_BANK_CODE}&accountNumber=${NG_ACCOUNT}`,
    { token: session.token },
  );
  const resolved = shape('resolve', resolvedSchema, resolveRes);
  check(
    'name enquiry for the sandbox Access Bank account -> 200 with an account name',
    resolveRes.status === 200 &&
      resolved?.bankName === 'ACCESS BANK' &&
      resolved.accountNumber === NG_ACCOUNT,
    resolveRes,
  );
  note(`bank returned account name "${resolved?.accountName ?? '?'}" (the sandbox picks a random name)`);
  expectStatus(
    'name enquiry with a 9-digit account number -> 400',
    await api('GET', `/v1/banks/ng/resolve?bankCode=${NG_BANK_CODE}&accountNumber=123456789`, {
      token: session.token,
    }),
    400,
    'VALIDATION_ERROR',
  );
  expectStatus(
    'name enquiry at a bank code not in the list -> 404',
    await api('GET', `/v1/banks/ng/resolve?bankCode=000000&accountNumber=${NG_ACCOUNT}`, {
      token: session.token,
    }),
    404,
    'NOT_FOUND',
  );
};

// ---- Rates and wallet value in NGN ----

const ratesSchema = z.strictObject({
  usdNgn: z.string().nullable(),
  usdNgnAsOf: z.string().nullable(),
  pricesAsOf: z.string().nullable(),
  pricesStale: z.boolean(),
  assets: z.array(
    z.strictObject({
      asset: z.string(),
      usd: z.string().nullable(),
      ngn: z.string().nullable(),
      source: z.enum(['fixed', 'market']),
    }),
  ),
});

const walletTotalSchema = z.object({
  totalUsd: z.string(),
  totalNgn: z.string().nullable(),
  usdNgnRate: z.string().nullable(),
  usdNgnRateAsOf: z.string().nullable(),
  assets: z.array(
    z.object({
      asset: z.string(),
      valueUsd: z.string().nullable(),
      valueNgn: z.string().nullable(),
      priceNgn: z.string().nullable(),
    }),
  ),
});

/** Within a kobo per naira-unit of rounding. */
const near = (a: number, b: number, tolerance: number): boolean => Math.abs(a - b) <= tolerance;

const checkRatesAndWalletValue = async (session: Session): Promise<void> => {
  section('offramps: NGN rate and wallet value in naira');
  const ratesRes = await api('GET', '/v1/rates');
  const rates = shape('GET /v1/rates', ratesSchema, ratesRes);
  const usdNgn = Number(rates?.usdNgn ?? NaN);
  check(
    'GET /v1/rates (no sign-in needed) -> 200 with a USD/NGN rate',
    ratesRes.status === 200 && usdNgn > 100 && rates?.usdNgnAsOf !== null,
    ratesRes,
  );
  note(`USD/NGN: ${rates?.usdNgn ?? '?'} as of ${rates?.usdNgnAsOf ?? '?'}`);
  const susd = rates?.assets.find((a) => a.asset === 'SUSD');
  const ckb = rates?.assets.find((a) => a.asset === 'CKB');
  check('SUSD ($1 stablecoin) is worth exactly the USD/NGN rate in naira', susd?.ngn === rates?.usdNgn, susd);
  check(
    'CKB naira price = CKB USD price x USD/NGN',
    ckb?.ngn != null && near(Number(ckb.ngn), Number(ckb.usd) * usdNgn, 0.000001),
    ckb,
  );

  const totalRes = await api('GET', '/v1/wallet/total', { token: session.token });
  const total = shape('GET /v1/wallet/total', walletTotalSchema, totalRes);
  check(
    'GET /v1/wallet/total -> totalNgn = totalUsd x rate (to the kobo, give or take rounding)',
    totalRes.status === 200 &&
      total?.totalNgn != null &&
      near(
        Number(total.totalNgn),
        Number(total.totalUsd) * Number(total.usdNgnRate),
        0.01 * Number(total.usdNgnRate),
      ),
    total,
  );
  check(
    'every priced asset in the wallet total has valueNgn and priceNgn',
    total?.assets.every((a) => a.valueUsd === null || (a.valueNgn !== null && a.priceNgn !== null)) === true,
    total?.assets,
  );
  note(`wallet total: $${total?.totalUsd ?? '?'} = NGN ${total?.totalNgn ?? '?'}`);
};

// ---- Recipients used as payout destinations ----

const createRecipient = async (session: Session, name: string, body: unknown): Promise<RecipientView> => {
  const res = await api('POST', '/v1/recipients', { token: session.token, body });
  const view = shape(name, recipientSchema, res);
  if (res.status !== 201 || !view) throw new Error(`${name}: HTTP ${res.status} ${JSON.stringify(res.body)}`);
  return view;
};

const createRecipients = async (session: Session): Promise<Recipients> => {
  section('offramps: payout recipients');
  const us = { country: 'US', accountHolderName: 'John A. Smith', bankName: 'JPMorgan Chase Bank' };
  const recipients: Recipients = {
    ng: await createRecipient(session, 'NG recipient', {
      country: 'NG',
      nickname: `Offramp NG ${RUN}`,
      accountHolderName: 'Sandbox Holder',
      bankCode: NG_BANK_CODE,
      accountNumber: NG_ACCOUNT,
    }),
    ach: await createRecipient(session, 'US ACH recipient', {
      ...us,
      nickname: `Offramp ACH ${RUN}`,
      accountNumber: digits(12),
      ach: { routingNumber: ACH_ROUTING, accountType: 'checking' },
    }),
    wire: await createRecipient(session, 'US wire recipient', {
      ...us,
      nickname: `Offramp Wire ${RUN}`,
      accountNumber: digits(12),
      wire: { routingNumber: WIRE_ROUTING },
      address,
      email: 'john.smith@example.com',
    }),
    both: await createRecipient(session, 'US ACH+wire recipient', {
      ...us,
      nickname: `Offramp Both ${RUN}`,
      accountNumber: digits(12),
      holderType: 'business',
      ach: { routingNumber: ACH_ROUTING, accountType: 'savings' },
      wire: { routingNumber: WIRE_ROUTING },
      address,
      email: 'ap@example.com',
    }),
  };
  check('created NG, US ACH, US wire and US ACH+wire recipients', true);
  return recipients;
};

// ---- Quotes and validation ----

const offrampBody = (
  recipient: RecipientView,
  extra: Record<string, unknown> = {},
): Record<string, unknown> => ({
  asset: ASSET,
  amount: PAYOUT,
  recipientId: recipient.id,
  ...extra,
});

const quote = (session: Session, body: unknown): Promise<ApiResponse> =>
  api('POST', '/v1/offramps/quote', { token: session.token, body });

const createOfframp = (session: Session, body: unknown, key = newIdempotencyKey()): Promise<ApiResponse> =>
  api('POST', '/v1/offramps', { token: session.token, idempotencyKey: key, body });

const checkQuotes = async (session: Session, r: Recipients): Promise<void> => {
  section('offramps: quotes');
  const ngRes = await quote(session, offrampBody(r.ng));
  const ng = shape('NGN quote', quoteSchema, ngRes);
  check(
    `quote ${PAYOUT} ${ASSET} -> NG: NGN via NIP, worth $1.00, NGN rate set`,
    ngRes.status === 200 &&
      ng?.rail === 'nip' &&
      ng.fiat.currency === 'NGN' &&
      ng.usdValue === '1.00' &&
      ng.rates.usdNgn !== null &&
      Number(ng.fiat.amount) > 100,
    ngRes,
  );
  note(`NGN quote: ${PAYOUT} ${ASSET} = NGN ${ng?.fiat.amount ?? '?'} at ${ng?.rates.usdNgn ?? '?'} NGN/USD`);
  check(
    'NGN quote: ngnValue equals the naira paid out',
    ng !== undefined && ng.ngnValue === ng.fiat.amount,
    ng,
  );
  const achRes = await quote(session, offrampBody(r.ach));
  const ach = shape('ACH quote', quoteSchema, achRes);
  check(
    `quote ${PAYOUT} ${ASSET} -> US ACH: USD 1.00, naira worth shown for reference`,
    achRes.status === 200 &&
      ach?.rail === 'ach' &&
      ach.fiat.amount === '1.00' &&
      ach.ngnValue !== null &&
      Number(ach.ngnValue) > 100,
    achRes,
  );

  const byUsdRes = await quote(session, offrampBody(r.ng, { amount: undefined, usdAmount: '1' }));
  const byUsd = shape('USD-amount quote', quoteSchema, byUsdRes);
  check(
    `quote by usdAmount "1" -> sells exactly 1 ${ASSET}, same naira as the crypto-amount quote`,
    byUsdRes.status === 200 && byUsd?.amount === '1' && byUsd.fiat.amount === ng?.fiat.amount,
    byUsdRes,
  );
  const ckbRes = await quote(
    session,
    offrampBody(r.ng, { asset: 'CKB', amount: undefined, usdAmount: '2.50' }),
  );
  const ckb = shape('CKB USD-amount quote', quoteSchema, ckbRes);
  const ckbPrice = Number(ckb?.rates.assetUsd ?? 0);
  check(
    'quote CKB by usdAmount "2.50" -> CKB amount = 2.50 / price (rounded up), worth at least $2.50 in naira',
    ckbRes.status === 200 &&
      ckb !== undefined &&
      Number(ckb.usdValue) >= 2.5 &&
      Math.abs(Number(ckb.amount) * ckbPrice - 2.5) < 0.0001 &&
      ckb.ngnValue === ckb.fiat.amount,
    ckbRes,
  );
  note(`CKB quote: $2.50 = ${ckb?.amount ?? '?'} CKB = NGN ${ckb?.ngnValue ?? '?'}`);
  for (const [name, body] of [
    ['both amount and usdAmount', offrampBody(r.ng, { usdAmount: '1' })],
    ['neither amount nor usdAmount', offrampBody(r.ng, { amount: undefined })],
    ['usdAmount with 3 decimals', offrampBody(r.ng, { amount: undefined, usdAmount: '1.005' })],
    ['usdAmount below the $1 minimum', offrampBody(r.ng, { amount: undefined, usdAmount: '0.99' })],
  ] as const) {
    expectStatus(`quote with ${name} -> 400`, await quote(session, body), 400, 'VALIDATION_ERROR');
  }
  const wireRes = await quote(session, offrampBody(r.both, { rail: 'wire' }));
  check(
    'quote to an ACH+wire recipient with rail "wire" -> 200',
    shape('wire quote', quoteSchema, wireRes)?.rail === 'wire',
    wireRes,
  );
};

const checkValidation = async (owner: Session, stranger: Session, r: Recipients): Promise<void> => {
  section('offramps: validation (no money moves)');
  const before = await getBalance(owner.token, ASSET);
  const invalid = async (
    name: string,
    body: unknown,
    status = 400,
    code = 'VALIDATION_ERROR',
  ): Promise<void> => {
    expectStatus(`${name} -> ${status}`, await createOfframp(owner, body), status, code);
  };
  await invalid(`below the $1 minimum (0.5 ${ASSET})`, offrampBody(r.ng, { amount: '0.5' }));
  await invalid(
    'below the $1 minimum (1 CKB, worth about $0.001)',
    offrampBody(r.ng, { asset: 'CKB', amount: '1' }),
  );
  await invalid('rail "wire" for a Nigerian recipient', offrampBody(r.ng, { rail: 'wire' }));
  await invalid('rail "nip" for a US recipient', offrampBody(r.ach, { rail: 'nip' }));
  await invalid('rail "wire" for an ACH-only recipient', offrampBody(r.ach, { rail: 'wire' }));
  await invalid('no rail for a recipient with both ACH and wire', offrampBody(r.both));
  await invalid('unsupported asset', offrampBody(r.ng, { asset: 'DOGE' }));
  await invalid('unknown field', offrampBody(r.ng, { fee: '0' }));
  await invalid(
    'unknown recipient',
    offrampBody(r.ng, { recipientId: '00000000-0000-4000-8000-000000000000' }),
    404,
    'NOT_FOUND',
  );
  await invalid(
    `more ${ASSET} than the balance`,
    offrampBody(r.ng, { amount: '100000' }),
    422,
    'INSUFFICIENT_FUNDS',
  );
  expectStatus(
    'another user cashing out to my recipient -> 404',
    await createOfframp(stranger, offrampBody(r.ng)),
    404,
    'NOT_FOUND',
  );
  expectStatus(
    'POST /v1/offramps without Idempotency-Key -> 400',
    await api('POST', '/v1/offramps', { token: owner.token, body: offrampBody(r.ng) }),
    400,
    'IDEMPOTENCY_KEY_REQUIRED',
  );
  expectStatus(
    'POST /v1/offramps without a token -> 401',
    await api('POST', '/v1/offramps', { body: offrampBody(r.ng) }),
    401,
    'UNAUTHORIZED',
  );
  const after = await getBalance(owner.token, ASSET);
  check(`${ASSET} balance unchanged by rejected requests`, after === before, { before, after });
};

// ---- Payouts ----

interface StartedPayout {
  label: string;
  offramp: OfframpView;
}

const startPayout = async (
  session: Session,
  label: string,
  recipient: RecipientView,
  extra: Record<string, unknown> = {},
): Promise<StartedPayout | undefined> => {
  const before = await getBalance(session.token, ASSET);
  const key = newIdempotencyKey();
  const body = offrampBody(recipient, extra);
  const res = await createOfframp(session, body, key);
  const offramp = shape(`${label} create`, offrampSchema, res);
  check(
    `${label}: POST /v1/offramps -> 202 in flight`,
    res.status === 202 && (offramp?.status === 'pending' || offramp?.status === 'processing'),
    res,
  );
  if (!offramp) {
    if (res.status === 201) note(`${label} was final immediately: ${JSON.stringify(res.body)}`);
    return undefined;
  }
  const after = await getBalance(session.token, ASSET);
  check(
    `${label}: ${PAYOUT} ${ASSET} reserved from the balance at once`,
    before - after === units(PAYOUT, 'SUSD'),
    {
      before,
      after,
    },
  );

  const again = await replay('POST', '/v1/offramps', { token: session.token, idempotencyKey: key, body });
  const replayed = shape(`${label} replay`, offrampSchema, again);
  check(`${label}: same Idempotency-Key replays the same cash out`, replayed?.id === offramp.id, again);
  const afterReplay = await getBalance(session.token, ASSET);
  check(`${label}: replay did not reserve again`, afterReplay === after, { after, afterReplay });
  note(
    `${label}: ${offramp.fiat.currency} ${offramp.fiat.amount} to ${offramp.recipient.accountName}, ref ${offramp.reference}`,
  );
  return { label, offramp };
};

const readOfframp = async (session: Session, id: string): Promise<OfframpView | undefined> =>
  offrampSchema.safeParse((await api('GET', `/v1/offramps/${id}`, { token: session.token })).body).data;

const isFinal = (o: OfframpView | undefined): boolean =>
  o !== undefined && (o.status === 'completed' || o.status === 'failed' || o.status === 'reversed');

/** Waits for the worker to finalize, then checks the money matches the outcome. */
const settlePayout = async (session: Session, payout: StartedPayout): Promise<OfframpView | undefined> => {
  const { label, offramp } = payout;
  const balanceBefore = await getBalance(session.token, ASSET);
  const result = await pollUntil(() => readOfframp(session, offramp.id), isFinal, {
    timeoutMs: env().VERIFY_OFFRAMP_TIMEOUT_SECONDS * 1000,
    intervalMs: 3000,
  });
  const final = result.value;
  if (!result.done) {
    check(`${label}: reached a final status within ${env().VERIFY_OFFRAMP_TIMEOUT_SECONDS}s`, false, final);
    return final;
  }
  const balanceAfter = await getBalance(session.token, ASSET);
  if (final?.status === 'completed') {
    check(
      `${label}: completed (Anchor ${final.providerStatus ?? '?'}), completedAt set`,
      final.completedAt !== null,
      final,
    );
    check(`${label}: the reserved ${ASSET} stays spent`, balanceAfter === balanceBefore, {
      balanceBefore,
      balanceAfter,
    });
    return final;
  }
  check(`${label}: completed`, false, {
    status: final?.status,
    providerStatus: final?.providerStatus,
    failureReason: final?.failureReason,
  });
  check(
    `${label}: failed payout refunded ${PAYOUT} ${ASSET} to the user`,
    balanceAfter - balanceBefore === units(PAYOUT, 'SUSD'),
    { balanceBefore, balanceAfter },
  );
  return final;
};

const checkPayouts = async (owner: Session, stranger: Session, r: Recipients): Promise<OfframpView[]> => {
  section('offramps: payouts (NGN via NIP, USD via ACH, USD via wire)');
  const started = [
    await startPayout(owner, 'NGN payout', r.ng),
    // Entered as dollars to cover the usdAmount path end to end.
    await startPayout(owner, 'USD ACH payout', r.ach, { amount: undefined, usdAmount: '1' }),
    await startPayout(owner, 'USD wire payout', r.wire),
  ].filter((p): p is StartedPayout => p !== undefined);

  section('offramps: payout outcomes (worker polling Anchor)');
  const finals: OfframpView[] = [];
  for (const payout of started) {
    const final = await settlePayout(owner, payout);
    if (final) finals.push(final);
  }

  section('offramps: history and access');
  const listRes = await api('GET', '/v1/offramps', { token: owner.token });
  const listed = z.object({ offramps: z.array(offrampSchema) }).safeParse(listRes.body).data?.offramps ?? [];
  check(
    'GET /v1/offramps lists every cash out from this run',
    started.every((p) => listed.some((o) => o.id === p.offramp.id)),
    listRes.status,
  );
  const first = started[0];
  if (first) {
    expectStatus(
      'another user GET /v1/offramps/:id -> 404',
      await api('GET', `/v1/offramps/${first.offramp.id}`, { token: stranger.token }),
      404,
      'NOT_FOUND',
    );
    const wallet = await api('GET', '/v1/wallet/transactions?asset=SUSD&limit=50', { token: owner.token });
    check(
      'wallet history shows the cash out reserve entry',
      JSON.stringify(wallet.body).includes(`"offrampId":"${first.offramp.id}"`),
      wallet.status,
    );
  }
  return finals;
};

// ---- Webhook ----

const sign = (raw: string, secret: string): string => createHmac('sha1', secret).update(raw).digest('base64');

const postWebhook = (raw: string, signature?: string): Promise<ApiResponse> =>
  api('POST', '/v1/webhooks/anchor', {
    rawBody: raw,
    headers: signature === undefined ? {} : { 'x-anchor-signature': signature },
  });

const checkWebhook = async (session: Session, target: OfframpView | undefined): Promise<void> => {
  section('offramps: Anchor webhook');
  const secret = env().ANCHOR_WEBHOOK_SECRET;
  if (!secret) {
    skip('Anchor webhook checks', 'set ANCHOR_WEBHOOK_SECRET (same value as the server) to run them');
    return;
  }
  const raw = JSON.stringify({
    data: {
      id: `verify-evt-${RUN}-${randomBytes(4).toString('hex')}`,
      type: 'nip.transfer.successful',
      attributes: { reference: target?.reference ?? 'pila00000000000000000000000000000000' },
    },
  });
  expectStatus('webhook without x-anchor-signature -> 401', await postWebhook(raw), 401, 'UNAUTHORIZED');
  expectStatus(
    'webhook signed with the wrong secret -> 401',
    await postWebhook(raw, sign(raw, `${secret}x`)),
    401,
    'UNAUTHORIZED',
  );
  expectStatus(
    'webhook body changed after signing -> 401',
    await postWebhook(raw.replace('successful', 'failed'), sign(raw, secret)),
    401,
    'UNAUTHORIZED',
  );
  const first = await postWebhook(raw, sign(raw, secret));
  check(
    'signed webhook naming our reference -> 200, matched 1 cash out',
    first.status === 200 &&
      JSON.stringify(first.body) === JSON.stringify({ received: true, matched: target ? 1 : 0 }),
    first,
  );
  const again = await postWebhook(raw, sign(raw, secret));
  check(
    'replayed webhook -> 200 duplicate',
    again.status === 200 && JSON.stringify(again.body).includes('"duplicate":true'),
    again,
  );

  const hexVariant = JSON.stringify({
    data: { id: `verify-evt-hex-${RUN}`, type: 'nip.transfer.initiated' },
  });
  const hexSignature = Buffer.from(createHmac('sha1', secret).update(hexVariant).digest('hex')).toString(
    'base64',
  );
  expectStatus(
    'signature as Base64 of the hex digest (Anchor sample code) -> 200',
    await postWebhook(hexVariant, hexSignature),
    200,
  );
  const malformed = '{"data":';
  expectStatus(
    'signed but malformed JSON -> 400',
    await postWebhook(malformed, sign(malformed, secret)),
    400,
    'VALIDATION_ERROR',
  );

  if (target) {
    const after = await readOfframp(session, target.id);
    check(
      'webhook re-read Anchor and left the final status unchanged',
      after?.status === target.status,
      after,
    );
  }
};

const cleanup = async (session: Session, recipients: Recipients | undefined): Promise<void> => {
  if (!recipients) return;
  for (const r of [recipients.ng, recipients.ach, recipients.wire, recipients.both]) {
    await api('DELETE', `/v1/recipients/${r.id}`, { token: session.token });
  }
};

export const run = async (): Promise<void> => {
  const [owner, stranger] = await seedSessions();
  await checkBanks(owner);
  const balance = await getBalance(owner.token, ASSET);
  const needed = units('3', 'SUSD');
  let recipients: Recipients | undefined;
  try {
    await checkRatesAndWalletValue(owner);
    recipients = await createRecipients(owner);
    await checkQuotes(owner, recipients);
    await checkValidation(owner, stranger, recipients);
    if (balance < needed) {
      skip(
        'NGN / ACH / wire payouts',
        `${owner.email} has ${balance} base units of ${ASSET}; needs 3 ${ASSET}`,
      );
      return;
    }
    const finals = await checkPayouts(owner, stranger, recipients);
    await checkWebhook(
      owner,
      finals.find((o) => o.rail === 'nip'),
    );
  } finally {
    await cleanup(owner, recipients);
  }
};

if (isMain(import.meta.url)) await runScripts([{ name: 'offramps', run }]);
