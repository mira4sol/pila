import {
  display,
  l1AddressSchema,
  l1DepositsSchema,
  require200,
  units,
  getBalance,
} from './verify/lib/api.js';
import { argValue, hasFlag } from './verify/lib/args.js';
import { env } from './verify/lib/env.js';
import { api } from './verify/lib/http.js';
import { payerKeyPath, sendCkb, testPayer } from './verify/lib/l1-payer.js';
import { cachedSession } from './verify/lib/session.js';
import { pollUntil } from './verify/lib/wait.js';

const USAGE = `Usage: npm run l1:deposit -- [--amount=200] [--user=1|2 | --email=<address>] [--no-wait]

Sends CKB from the local test payer wallet to the user's L1 deposit address (GET /v1/deposits/l1/address)
and waits until Pila credits it. Run "npm run login" first and fund the payer (npm run l1:wallet).`;

const pickEmail = (): string => {
  const explicit = argValue('email');
  if (explicit) return explicit.trim().toLowerCase();
  const { SEED_USER_EMAIL, SEED_USER_2_EMAIL } = env();
  return argValue('user') === '2' ? SEED_USER_2_EMAIL : SEED_USER_EMAIL;
};

const main = async (): Promise<void> => {
  if (hasFlag('help')) {
    console.log(USAGE);
    return;
  }
  const amount = argValue('amount') ?? '200';
  const email = pickEmail();
  const session = await cachedSession(email);
  if (!session) throw new Error(`Not logged in as ${email}. Run: npm run login -- --email=${email}`);
  const payer = await testPayer();
  if (!payer) throw new Error(`No test payer key at ${payerKeyPath()}; run npm run l1:wallet -- --new-payer`);

  const { address, requiredConfirmations } = require200(
    'GET /v1/deposits/l1/address',
    l1AddressSchema,
    await api('GET', '/v1/deposits/l1/address', { token: session.token }),
  );
  const before = await getBalance(session.token, 'CKB');
  const txHash = await sendCkb(payer, address, units(amount, 'CKB'));
  console.log(`Sent ${amount} CKB to ${address}\n  tx ${txHash}`);
  if (hasFlag('no-wait')) return;

  console.log(`Waiting for ${requiredConfirmations} confirmations…`);
  const result = await pollUntil(
    async () => {
      const { deposits } = require200(
        'GET /v1/deposits/l1',
        l1DepositsSchema,
        await api('GET', '/v1/deposits/l1?limit=100', { token: session.token }),
      );
      return deposits.find((deposit) => deposit.txHash === txHash);
    },
    (deposit) => deposit?.status === 'credited',
    { timeoutMs: env().VERIFY_L1_TIMEOUT_SECONDS * 1000, intervalMs: 5_000 },
  );
  if (!result.done) throw new Error(`Not credited yet (status ${result.value?.status ?? 'not seen'})`);
  const after = await getBalance(session.token, 'CKB');
  console.log(`Credited. CKB balance ${display(before, 'CKB')} -> ${display(after, 'CKB')}`);
};

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
