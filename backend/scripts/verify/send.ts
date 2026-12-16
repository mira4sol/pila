import { z } from 'zod';
import type { AssetSymbol } from '../../src/config/assets.js';
import {
  createdDepositSchema,
  depositSchema,
  display,
  getBalance,
  getDeposit,
  getTransfer,
  shape,
  transferSchema,
  units,
  type TransferView,
} from './lib/api.js';
import { check, expectStatus, isMain, note, section, skip } from './lib/assert.js';
import { api, type ApiResponse } from './lib/http.js';
import { newIdempotencyKey, replay } from './lib/idempotency.js';
import { payerConfigured, payerGetPayment, payerNewInvoice, payerSendPayment } from './lib/payer.js';
import { runScripts } from './lib/runner.js';
import { hasFlag } from './lib/args.js';
import { env } from './lib/env.js';
import { cachedSession, getSession, type Session } from './lib/session.js';
import { pollUntil } from './lib/wait.js';

/**
 * POST /v1/transfers takes whatever the user typed in "send to" and decides the route:
 *   1. a Pila email                         -> internal ledger move
 *   2. a deposit invoice Pila made for a user -> internal ledger move (invoice cancelled on the node)
 *   3. any other Fiber invoice               -> external Fiber payment
 */

const CKB: AssetSymbol = 'CKB';
const EMAIL_AMOUNT = units('0.01', CKB);
const PILA_INVOICE_AMOUNT = units('0.02', CKB);
const EXTERNAL_AMOUNT = units('0.5', CKB);
const SETTLE_TIMEOUT_MS = 180_000;

const paymentLinkSchema = z.object({ status: z.string(), invoice: z.string().nullable() });

/** User 2 receives by email without logging in; reading their balance or issuing their invoice needs a session. */
interface Recipient {
  email: string;
  session: Session | undefined;
}

const send = (session: Session, body: unknown, key = newIdempotencyKey()): Promise<ApiResponse> =>
  api('POST', '/v1/transfers', { token: session.token, idempotencyKey: key, body });

const createDeposit = async (
  session: Session,
  amount: bigint,
): Promise<z.infer<typeof createdDepositSchema> | undefined> => {
  const res = await api('POST', '/v1/deposits', {
    token: session.token,
    idempotencyKey: newIdempotencyKey(),
    body: { asset: CKB, amount: display(amount, CKB) },
  });
  const deposit = shape('POST /v1/deposits', createdDepositSchema, res);
  check(
    `${session.email} creates a ${display(amount, CKB)} CKB deposit invoice -> 201`,
    res.status === 201 && deposit !== undefined,
    res,
  );
  return deposit;
};

const checkRouting = async (first: Session): Promise<void> => {
  section('send: input validation');
  expectStatus(
    'unrecognised "to" -> 422 INVALID_DESTINATION',
    await send(first, { asset: CKB, amount: '0.01', to: 'not-a-destination' }),
    422,
    'INVALID_DESTINATION',
  );
  expectStatus(
    'email without an amount -> 400',
    await send(first, { asset: CKB, to: 'someone@example.org' }),
    400,
    'VALIDATION_ERROR',
  );
  expectStatus(
    'email that is not a Pila user -> 404',
    await send(first, { asset: CKB, amount: '0.01', to: `nobody-${Date.now()}@example.org` }),
    404,
    'NOT_FOUND',
  );
};

/** Case 1: a Pila email is an internal transfer. */
const checkEmail = async (first: Session, second: Recipient): Promise<void> => {
  section('send case 1: Pila email -> internal');
  const recipientBalance = async (): Promise<bigint | undefined> =>
    second.session ? getBalance(second.session.token, CKB) : undefined;
  const [before1, before2] = await Promise.all([getBalance(first.token, CKB), recipientBalance()]);
  const key = newIdempotencyKey();
  const body = { asset: CKB, amount: display(EMAIL_AMOUNT, CKB), to: second.email.toUpperCase() };
  const res = await send(first, body, key);
  const transfer = shape('POST /v1/transfers (email)', transferSchema, res);
  check(
    `user1 -> user2 ${display(EMAIL_AMOUNT, CKB)} CKB by email -> 201 internal succeeded, no fee`,
    res.status === 201 &&
      transfer?.kind === 'internal' &&
      transfer.status === 'succeeded' &&
      transfer.recipientUserId !== null &&
      transfer.recipientUserId !== first.user.id &&
      (second.session === undefined || transfer.recipientUserId === second.session.user.id) &&
      transfer.fee === '0',
    res,
  );
  const replayed = await replay('POST', '/v1/transfers', { token: first.token, idempotencyKey: key, body });
  check(
    'same Idempotency-Key replays the same transfer',
    replayed.status === 201 && shape('replay', transferSchema, replayed)?.id === transfer?.id,
    replayed,
  );
  const [after1, after2] = await Promise.all([getBalance(first.token, CKB), recipientBalance()]);
  check(`sender down exactly ${display(EMAIL_AMOUNT, CKB)} CKB`, before1 - after1 === EMAIL_AMOUNT, {
    before1,
    after1,
  });
  if (before2 === undefined || after2 === undefined) {
    skip('recipient up exactly the amount', 'user 2 is not logged in, so their balance cannot be read');
    return;
  }
  check(`recipient up exactly ${display(EMAIL_AMOUNT, CKB)} CKB`, after2 - before2 === EMAIL_AMOUNT, {
    before2,
    after2,
  });
};

/** Payer node tries to pay an invoice our node cancelled; it must never reach Success. */
const outsidePaymentFails = async (invoice: string): Promise<boolean> => {
  try {
    const sent = await payerSendPayment(invoice, 30);
    if (sent.status === 'Failed') return true;
    const final = await pollUntil(
      () => payerGetPayment(sent.paymentHash),
      (p) => p.status === 'Success' || p.status === 'Failed',
      { timeoutMs: 60_000, intervalMs: 1_000 },
    );
    return final.value?.status !== 'Success';
  } catch {
    return true; // the payer node refused to send at all
  }
};

/** Case 2: a deposit invoice Pila issued to another user is settled inside the ledger. */
const checkPilaInvoice = async (first: Session, second: Session): Promise<void> => {
  section('send case 2: Pila user deposit invoice -> internal');
  const deposit = await createDeposit(second, PILA_INVOICE_AMOUNT);
  if (!deposit) return;
  const [before1, before2] = await Promise.all([getBalance(first.token, CKB), getBalance(second.token, CKB)]);

  const res = await send(first, { asset: CKB, to: deposit.invoice });
  const transfer = shape('POST /v1/transfers (Pila invoice)', transferSchema, res);
  check(
    'user1 pays user2 deposit invoice -> 201 internal succeeded, no fee, amount from the invoice',
    res.status === 201 &&
      transfer?.kind === 'internal' &&
      transfer.status === 'succeeded' &&
      transfer.recipientUserId === second.user.id &&
      transfer.amount === display(PILA_INVOICE_AMOUNT, CKB) &&
      transfer.fee === '0' &&
      transfer.paymentHash === deposit.paymentHash,
    res,
  );

  const [after1, after2] = await Promise.all([getBalance(first.token, CKB), getBalance(second.token, CKB)]);
  check(
    `sender down exactly ${display(PILA_INVOICE_AMOUNT, CKB)} CKB`,
    before1 - after1 === PILA_INVOICE_AMOUNT,
    { before1, after1 },
  );
  check(
    `recipient up exactly ${display(PILA_INVOICE_AMOUNT, CKB)} CKB`,
    after2 - before2 === PILA_INVOICE_AMOUNT,
    { before2, after2 },
  );

  const view = await getDeposit(second.token, deposit.id);
  check("recipient's deposit is now paid", view.status === 'paid' && view.paidAt !== null, view);
  if (deposit.shortId) {
    const link = await api('GET', `/v1/payment-links/${deposit.shortId}`);
    const linkView = shape('GET /v1/payment-links/:shortId', paymentLinkSchema, link);
    check(
      'payment link shows paid and no longer offers the invoice',
      linkView?.status === 'paid' && linkView.invoice === null,
      link,
    );
  }

  expectStatus(
    'paying the same invoice again -> 422',
    await send(first, { asset: CKB, to: deposit.invoice }),
    422,
    'INVALID_DESTINATION',
  );
  if (payerConfigured()) {
    check(
      'an outside Fiber payment to the same invoice fails (it was cancelled on the node)',
      await outsidePaymentFails(deposit.invoice),
    );
  } else {
    skip('outside Fiber payment to the settled invoice fails', 'PAYER_FIBER_RPC_URL not set');
  }
  check('recipient credited once', (await getBalance(second.token, CKB)) - before2 === PILA_INVOICE_AMOUNT);

  const own = await createDeposit(first, PILA_INVOICE_AMOUNT);
  if (own) {
    expectStatus(
      'paying your own deposit invoice -> 422',
      await send(first, { asset: CKB, to: own.invoice }),
      422,
      'INVALID_DESTINATION',
    );
    const ownView = shape(
      'own deposit',
      depositSchema,
      await api('GET', `/v1/deposits/${own.id}`, { token: first.token }),
    );
    check('own deposit stays open (its invoice was not cancelled)', ownView?.status === 'open', ownView);
  }
};

/** Case 3: an invoice from any other Fiber node is paid over Fiber. */
const checkExternalInvoice = async (first: Session): Promise<void> => {
  section('send case 3: outside Fiber invoice -> external');
  if (!payerConfigured()) {
    skip('external Fiber payment', 'PAYER_FIBER_RPC_URL not set (the payer node issues the outside invoice)');
    return;
  }
  const before = await getBalance(first.token, CKB);
  const invoice = await payerNewInvoice({
    asset: CKB,
    amount: EXTERNAL_AMOUNT,
    expirySeconds: 600,
    description: 'verify send external',
  });
  const res = await send(first, { asset: CKB, to: invoice.invoice });
  const transfer = shape('POST /v1/transfers (outside invoice)', transferSchema, res);
  check(
    `pay an outside ${display(EXTERNAL_AMOUNT, CKB)} CKB invoice -> 202 external`,
    res.status === 202 && transfer?.kind === 'external' && transfer.recipientUserId === null,
    res,
  );
  if (!transfer) return;

  const final = await pollUntil(
    () => getTransfer(first.token, transfer.id),
    (t: TransferView) => t.status !== 'pending',
    { timeoutMs: SETTLE_TIMEOUT_MS, intervalMs: 2_000 },
  );
  const settled = final.value;
  check('external transfer ends succeeded', settled?.status === 'succeeded', settled);
  if (settled?.status !== 'succeeded') return;
  const fee = units(settled.fee, CKB);
  note(`routing fee ${settled.fee} CKB`);
  const after = await getBalance(first.token, CKB);
  check(
    `sender down exactly amount + fee (${display(EXTERNAL_AMOUNT + fee, CKB)} CKB)`,
    before - after === EXTERNAL_AMOUNT + fee,
    { before, after },
  );
};

export const run = async (): Promise<void> => {
  const { SEED_USER_EMAIL, SEED_USER_2_EMAIL } = env();
  const first = await getSession(SEED_USER_EMAIL);
  // User 2 is optional: with --otp2 (or a saved login) every case runs; without it case 2 is skipped.
  const second: Recipient = {
    email: SEED_USER_2_EMAIL,
    session: hasFlag('otp2') ? await getSession(SEED_USER_2_EMAIL) : await cachedSession(SEED_USER_2_EMAIL),
  };
  const needed = EMAIL_AMOUNT + PILA_INVOICE_AMOUNT + EXTERNAL_AMOUNT * 2n;
  const balance = await getBalance(first.token, CKB);
  if (balance < needed) {
    skip('send', `user 1 has ${display(balance, CKB)} CKB; needs >= ${display(needed, CKB)}`);
    return;
  }
  await checkRouting(first);
  await checkEmail(first, second);
  if (second.session) {
    await checkPilaInvoice(first, second.session);
  } else {
    section('send case 2: Pila user deposit invoice -> internal');
    skip(
      'Pila user deposit invoice -> internal',
      'user 2 must be logged in to issue the invoice (npm run login -- --user=2, or pass --otp2)',
    );
  }
  await checkExternalInvoice(first);
};

if (isMain(import.meta.url)) await runScripts([{ name: 'send', run }]);
