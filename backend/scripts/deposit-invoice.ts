import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { asAsset, createdDepositSchema } from './verify/lib/api.js';
import { argValue, hasFlag } from './verify/lib/args.js';
import { env } from './verify/lib/env.js';
import { api, errorCode } from './verify/lib/http.js';
import { newIdempotencyKey } from './verify/lib/idempotency.js';
import { cachedSession } from './verify/lib/session.js';

const AMOUNT = '1';
const OUTPUT_DIR = new URL('../.local/', import.meta.url);
const OUTPUT_FILE = new URL('deposit-invoice.txt', OUTPUT_DIR);

const USAGE = `Usage: npm run deposit:invoice -- [--asset=SUSD] [--user=1|2 | --email=<address>]

Creates a ${AMOUNT}-unit deposit invoice through POST /v1/deposits for a logged-in user
(run "npm run login" first), prints it and saves it to .local/deposit-invoice.txt.`;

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
  const asset = asAsset(argValue('asset') ?? 'SUSD');
  const email = pickEmail();
  const session = await cachedSession(email);
  if (!session) throw new Error(`Not logged in as ${email}. Run: npm run login -- --email=${email}`);

  const res = await api('POST', '/v1/deposits', {
    token: session.token,
    idempotencyKey: newIdempotencyKey(),
    body: { asset, amount: AMOUNT },
  });
  const parsed = createdDepositSchema.safeParse(res.body);
  if (res.status !== 201 || !parsed.success) {
    throw new Error(`POST /v1/deposits: HTTP ${res.status} ${errorCode(res) ?? ''}`.trim());
  }
  const deposit = parsed.data;

  await mkdir(OUTPUT_DIR, { recursive: true });
  await writeFile(OUTPUT_FILE, deposit.invoice, { mode: 0o600 });

  console.log(
    `Deposit ${deposit.id} for ${email}: ${deposit.amount} ${deposit.asset}, expires ${deposit.expiresAt}`,
  );
  console.log(`Saved to ${fileURLToPath(OUTPUT_FILE)}\n`);
  console.log(deposit.invoice);
};

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
