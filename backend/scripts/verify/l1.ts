import { randomUUID } from 'node:crypto';
import type { ccc } from '@ckb-ccc/core';
import {
  display,
  getBalance,
  getTransfer,
  l1AddressSchema,
  l1DepositSchema,
  l1DepositsSchema,
  onchainPreviewSchema,
  require200,
  sameJson,
  shape,
  transferSchema,
  units,
  walletTransactionsSchema,
  type L1DepositView,
  type TransferView,
} from './lib/api.js';
import { argValue } from './lib/args.js';
import { check, expectStatus, isMain, note, section, skip } from './lib/assert.js';
import { env } from './lib/env.js';
import { api } from './lib/http.js';
import { newIdempotencyKey, replay } from './lib/idempotency.js';
import { ckbBalanceOf, payerAddress, payerKeyPath, sendCkb, testPayer } from './lib/l1-payer.js';
import { runScripts } from './lib/runner.js';
import { cachedSession, getSession, type Session } from './lib/session.js';
import { pollUntil } from './lib/wait.js';

const CKB = 'CKB';
/** Display CKB. Overridable: --deposit=300 --withdraw=100. Withdrawals need at least 61 CKB (one cell). */
const DEPOSIT = argValue('deposit') ?? '300';
const WITHDRAW = argValue('withdraw') ?? '100';
const INTERNAL = '0.5';
const MAINNET_ADDRESS =
  'ckb1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqfyn9v06khcdsnmql82cr2qp875k6t3f6gq0w6dqk';
const POLL_MS = 5_000;

const timeoutMs = (): number => env().VERIFY_L1_TIMEOUT_SECONDS * 1000;

const depositAddress = async (session: Session): Promise<string> =>
  require200(
    'GET /v1/deposits/l1/address',
    l1AddressSchema,
    await api('GET', '/v1/deposits/l1/address', { token: session.token }),
  ).address;

const postOnchain = (
  session: Session,
  body: unknown,
  idempotencyKey = newIdempotencyKey(),
): ReturnType<typeof api> =>
  api('POST', '/v1/transfers/onchain', { token: session.token, idempotencyKey, body });

const preview = (session: Session, body: unknown): ReturnType<typeof api> =>
  api('POST', '/v1/transfers/onchain/preview', { token: session.token, body });

const checkAddresses = async (first: Session, second: Session | undefined): Promise<void> => {
  section('l1: deposit address');
  expectStatus('no JWT -> 401', await api('GET', '/v1/deposits/l1/address'), 401, 'UNAUTHORIZED');
  const res = await api('GET', '/v1/deposits/l1/address', { token: first.token });
  const view = shape('GET /v1/deposits/l1/address', l1AddressSchema, res);
  check('200 with a ckt1 testnet address and a QR code', res.status === 200 && view !== undefined, res.body);
  const again = await depositAddress(first);
  check('same address on every call', view?.address === again, { first: view?.address, again });
  if (second) {
    const other = await depositAddress(second);
    check('each user gets their own address', other !== again);
  }
  const list = await api('GET', '/v1/deposits/l1', { token: first.token });
  check(
    'GET /v1/deposits/l1 lists deposits',
    list.status === 200 && shape('list', l1DepositsSchema, list) !== undefined,
  );
  expectStatus(
    'GET /v1/deposits/l1/<unknown id> -> 404',
    await api('GET', `/v1/deposits/l1/${randomUUID()}`, { token: first.token }),
    404,
    'NOT_FOUND',
  );
  expectStatus(
    'GET /v1/deposits/l1/<not a uuid> -> 400',
    await api('GET', '/v1/deposits/l1/nope', { token: first.token }),
    400,
    'VALIDATION_ERROR',
  );
};

const checkValidation = async (first: Session, payer: string | undefined): Promise<void> => {
  section('l1: withdrawal validation');
  const ownAddress = await depositAddress(first);
  const target = payer ?? ownAddress;
  expectStatus(
    'missing Idempotency-Key -> 400',
    await api('POST', '/v1/transfers/onchain', {
      token: first.token,
      body: { asset: CKB, amount: '100', address: target },
    }),
    400,
    'IDEMPOTENCY_KEY_REQUIRED',
  );
  expectStatus(
    'mainnet address -> 422',
    await postOnchain(first, { asset: CKB, amount: '100', address: MAINNET_ADDRESS }),
    422,
    'INVALID_DESTINATION',
  );
  expectStatus(
    'malformed testnet address -> 422',
    await postOnchain(first, { asset: CKB, amount: '100', address: 'ckt1qqqqqqqqqqqqq' }),
    422,
    'INVALID_DESTINATION',
  );
  expectStatus(
    'own deposit address -> 422',
    await postOnchain(first, { asset: CKB, amount: '100', address: ownAddress }),
    422,
    'INVALID_DESTINATION',
  );
  expectStatus(
    'POST /v1/transfers to a CKB address without amount -> 400',
    await api('POST', '/v1/transfers', {
      token: first.token,
      idempotencyKey: newIdempotencyKey(),
      body: { asset: CKB, to: target },
    }),
    400,
    'VALIDATION_ERROR',
  );
  if (!payer) {
    skip('outside-address validation', `no test payer key (${payerKeyPath()})`);
    return;
  }
  expectStatus(
    'below the 61 CKB cell minimum -> 400',
    await postOnchain(first, { asset: CKB, amount: '60', address: payer }),
    400,
    'VALIDATION_ERROR',
  );
  expectStatus(
    'more than the balance -> 422',
    await postOnchain(first, { asset: CKB, amount: '90000000', address: payer }),
    422,
    'INSUFFICIENT_FUNDS',
  );
  const res = await preview(first, { asset: CKB, address: payer });
  const view = shape('preview', onchainPreviewSchema, res);
  check('preview reports the 61 CKB minimum', view?.minAmount === '61' && !view.internal, res.body);
};

const checkInternalRouting = async (first: Session, second: Session | undefined): Promise<void> => {
  section('l1: sending to another Pila user’s deposit address stays inside Pila');
  if (!second) {
    skip('internal routing', 'user 2 is not logged in (npm run login -- --user=2)');
    return;
  }
  const amount = units(INTERNAL, CKB);
  const [before1, before2] = await Promise.all([getBalance(first.token, CKB), getBalance(second.token, CKB)]);
  if (before1 < amount) {
    skip('internal routing', `user 1 has ${display(before1, CKB)} CKB; needs ${INTERNAL}`);
    return;
  }
  const address = await depositAddress(second);
  const view = shape(
    'preview',
    onchainPreviewSchema,
    await preview(first, { asset: CKB, amount: INTERNAL, address }),
  );
  check('preview says internal, no fee', view?.internal === true && view.fee === '0', view);
  const res = await api('POST', '/v1/transfers', {
    token: first.token,
    idempotencyKey: newIdempotencyKey(),
    body: { asset: CKB, amount: INTERNAL, to: address },
  });
  const transfer = shape('POST /v1/transfers', transferSchema, res);
  check(
    '201 internal transfer, succeeded',
    res.status === 201 && transfer?.kind === 'internal' && transfer.status === 'succeeded',
    res.body,
  );
  const [after1, after2] = await Promise.all([getBalance(first.token, CKB), getBalance(second.token, CKB)]);
  check(
    'sender debited, recipient credited, nothing on chain',
    before1 - after1 === amount && after2 - before2 === amount,
    {
      sender: display(before1 - after1, CKB),
      recipient: display(after2 - before2, CKB),
    },
  );
};

const findDeposit = async (session: Session, txHash: string): Promise<L1DepositView | undefined> => {
  const { deposits } = require200(
    'GET /v1/deposits/l1',
    l1DepositsSchema,
    await api('GET', '/v1/deposits/l1?limit=100', { token: session.token }),
  );
  return deposits.find((deposit) => deposit.txHash === txHash);
};

const checkDeposit = async (first: Session, payer: ccc.SignerCkbPrivateKey): Promise<boolean> => {
  section(`l1: deposit ${DEPOSIT} CKB from an outside wallet`);
  const amount = units(DEPOSIT, CKB);
  const address = await depositAddress(first);
  const before = await getBalance(first.token, CKB);
  const txHash = await sendCkb(payer, address, amount);
  note(`sent ${DEPOSIT} CKB to the deposit address in ${txHash}`);

  const seen = await pollUntil(
    () => findDeposit(first, txHash),
    (d) => d !== undefined,
    {
      timeoutMs: timeoutMs(),
      intervalMs: POLL_MS,
    },
  );
  check('deposit shows up (pending until confirmed)', seen.done, seen.value);
  if (seen.value) {
    check(
      'recorded amount matches what was sent',
      seen.value.amount === DEPOSIT && seen.value.asset === CKB,
      seen.value,
    );
  }
  const credited = await pollUntil(
    () => findDeposit(first, txHash),
    (d) => d?.status === 'credited',
    {
      timeoutMs: timeoutMs(),
      intervalMs: POLL_MS,
    },
  );
  if (!check('deposit credited after the required confirmations', credited.done, credited.value))
    return false;
  const byId = await api('GET', `/v1/deposits/l1/${credited.value?.id ?? ''}`, { token: first.token });
  check('GET /v1/deposits/l1/:id returns it', shape('by id', l1DepositSchema, byId)?.status === 'credited');
  const after = await getBalance(first.token, CKB);
  check(`balance up by exactly ${DEPOSIT} CKB`, after - before === amount, {
    before: display(before, CKB),
    after: display(after, CKB),
  });
  const history = shape(
    'wallet transactions',
    walletTransactionsSchema,
    await api('GET', '/v1/wallet/transactions?limit=20', { token: first.token }),
  );
  check(
    'wallet history has the deposit',
    history?.transactions.some(
      (t) => t.type === 'deposit' && t.direction === 'in' && t.amount === DEPOSIT,
    ) === true,
  );
  const swept = await pollUntil(
    () => ckbBalanceOf(address),
    (balance) => balance === 0n,
    {
      timeoutMs: timeoutMs(),
      intervalMs: POLL_MS,
    },
  );
  check('deposit swept from the user’s address into the hot wallet', swept.done, {
    left: swept.value === undefined ? null : display(swept.value, CKB),
  });
  return true;
};

const waitForPayable = async (first: Session, address: string): Promise<boolean> => {
  const body = { asset: CKB, amount: WITHDRAW, address };
  const ready = await pollUntil(
    async () => shape('preview', onchainPreviewSchema, await preview(first, body)),
    (view) => view?.payable === true,
    { timeoutMs: timeoutMs(), intervalMs: POLL_MS },
  );
  return check(
    'hot wallet can pay the withdrawal (preview payable, fee quoted)',
    ready.done && ready.value?.fee !== null,
    ready.value,
  );
};

const checkWithdrawal = async (first: Session, payer: ccc.SignerCkbPrivateKey): Promise<void> => {
  section(`l1: withdraw ${WITHDRAW} CKB to an outside L1 address`);
  const address = await payerAddress(payer);
  if (!(await waitForPayable(first, address))) return;
  const amount = units(WITHDRAW, CKB);
  const [before, payerBefore] = await Promise.all([getBalance(first.token, CKB), ckbBalanceOf(address)]);

  const key = newIdempotencyKey();
  const options = {
    token: first.token,
    idempotencyKey: key,
    body: { asset: CKB, amount: WITHDRAW, to: address },
  };
  const res = await api('POST', '/v1/transfers', options);
  const transfer = shape('POST /v1/transfers', transferSchema, res);
  if (
    !check(
      '202 onchain transfer, pending, with a tx hash',
      res.status === 202 &&
        transfer?.kind === 'onchain' &&
        transfer.status === 'pending' &&
        transfer.txHash !== null,
      res.body,
    ) ||
    !transfer
  )
    return;
  note(`L1 transaction ${transfer.txHash ?? ''}`);
  const again = await replay('POST', '/v1/transfers', options);
  check(
    'same Idempotency-Key replays the same response',
    again.status === 202 && sameJson(again.body, res.body),
  );
  const fee = units(transfer.feeReserve, CKB);
  check('network fee quoted on top of the amount', fee > 0n && fee < units('0.01', CKB), {
    fee: transfer.feeReserve,
  });
  const reserved = await getBalance(first.token, CKB);
  check('amount + fee reserved from the balance', before - reserved === amount + fee, {
    reserved: display(before - reserved, CKB),
  });

  const done = await pollUntil(
    () => getTransfer(first.token, transfer.id),
    (t: TransferView) => t.status !== 'pending',
    {
      timeoutMs: timeoutMs(),
      intervalMs: POLL_MS,
    },
  );
  if (
    !check(
      'withdrawal succeeded after the required confirmations',
      done.value?.status === 'succeeded',
      done.value,
    )
  )
    return;
  check('fee charged equals the quoted fee', done.value?.fee === transfer.feeReserve, done.value);
  const [after, payerAfter] = await Promise.all([getBalance(first.token, CKB), ckbBalanceOf(address)]);
  check(`balance down by exactly ${WITHDRAW} CKB + fee`, before - after === amount + fee, {
    spent: display(before - after, CKB),
  });
  check(`outside wallet received exactly ${WITHDRAW} CKB`, payerAfter - payerBefore === amount, {
    received: display(payerAfter - payerBefore, CKB),
  });
};

export const run = async (): Promise<void> => {
  const { SEED_USER_EMAIL, SEED_USER_2_EMAIL } = env();
  const first = await getSession(SEED_USER_EMAIL);
  const second = await cachedSession(SEED_USER_2_EMAIL);
  const payer = await testPayer();
  const payerAddr = payer ? await payerAddress(payer) : undefined;

  await checkAddresses(first, second);
  await checkValidation(first, payerAddr);
  await checkInternalRouting(first, second);
  if (!payer || !payerAddr) {
    skip('l1 deposit and withdrawal on chain', `no test payer key; run npm run l1:wallet -- --new-payer`);
    return;
  }
  const payerCkb = await ckbBalanceOf(payerAddr);
  if (payerCkb < units(DEPOSIT, CKB) + units('1', CKB)) {
    skip(
      'l1 deposit and withdrawal on chain',
      `test payer ${payerAddr} has ${display(payerCkb, CKB)} CKB; fund it at https://faucet.nervos.org`,
    );
    return;
  }
  if (await checkDeposit(first, payer)) await checkWithdrawal(first, payer);
};

if (isMain(import.meta.url)) await runScripts([{ name: 'l1', run }]);
