import { display, getBalance, getTransfer, transferSchema, type TransferView } from './verify/lib/api.js';
import { argValue, hasFlag } from './verify/lib/args.js';
import { env } from './verify/lib/env.js';
import { api, errorCode } from './verify/lib/http.js';
import { newIdempotencyKey } from './verify/lib/idempotency.js';
import { payerAddress, testPayer } from './verify/lib/l1-payer.js';
import { cachedSession } from './verify/lib/session.js';
import { pollUntil } from './verify/lib/wait.js';

const USAGE = `Usage: npm run l1:withdraw -- [--amount=100] [--asset=CKB] [--to=<ckt1 address>] [--user=1|2] [--no-wait]

Sends from the user's Pila balance to an L1 testnet address through POST /v1/transfers and waits for
it to confirm. --to defaults to the local test payer wallet.`;

const main = async (): Promise<void> => {
  if (hasFlag('help')) {
    console.log(USAGE);
    return;
  }
  const amount = argValue('amount') ?? '100';
  const asset = argValue('asset') ?? 'CKB';
  const { SEED_USER_EMAIL, SEED_USER_2_EMAIL } = env();
  const email = argValue('email') ?? (argValue('user') === '2' ? SEED_USER_2_EMAIL : SEED_USER_EMAIL);
  const session = await cachedSession(email);
  if (!session) throw new Error(`Not logged in as ${email}. Run: npm run login -- --email=${email}`);
  const payer = await testPayer();
  const to = argValue('to') ?? (payer ? await payerAddress(payer) : undefined);
  if (!to)
    throw new Error(
      'Pass --to=<ckt1 address> (or create a test payer with npm run l1:wallet -- --new-payer)',
    );

  const res = await api('POST', '/v1/transfers', {
    token: session.token,
    idempotencyKey: newIdempotencyKey(),
    body: { asset, amount, to },
  });
  const parsed = transferSchema.safeParse(res.body);
  if (!parsed.success || (res.status !== 202 && res.status !== 201)) {
    throw new Error(
      `POST /v1/transfers: HTTP ${res.status} ${errorCode(res) ?? ''} ${JSON.stringify(res.body)}`,
    );
  }
  const transfer = parsed.data;
  console.log(
    `Transfer ${transfer.id}: ${transfer.kind} ${transfer.status}, ${amount} ${asset} + fee ${transfer.feeReserve}` +
      (transfer.txHash ? `\n  tx ${transfer.txHash}` : ''),
  );
  if (hasFlag('no-wait') || transfer.status !== 'pending') return;

  const done = await pollUntil(
    () => getTransfer(session.token, transfer.id),
    (t: TransferView) => t.status !== 'pending',
    { timeoutMs: env().VERIFY_L1_TIMEOUT_SECONDS * 1000, intervalMs: 5_000 },
  );
  console.log(
    `Status: ${done.value?.status ?? 'unknown'}${done.value?.failureReason ? ` (${done.value.failureReason})` : ''}`,
  );
  if (asset === 'CKB')
    console.log(`CKB balance now ${display(await getBalance(session.token, 'CKB'), 'CKB')}`);
};

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
