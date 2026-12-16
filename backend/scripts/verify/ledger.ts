import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { asAsset, balancesSchema, listAssets, shape, units, walletTransactionsSchema } from './lib/api.js';
import { check, expectStatus, isMain, note, section, skip } from './lib/assert.js';
import { api } from './lib/http.js';
import { runScripts } from './lib/runner.js';
import { seedSessions, type Session } from './lib/session.js';

const BACKEND_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const RECONCILE_TIMEOUT_MS = 120_000;
const PAGE_LIMIT = 100;

const runReconcile = (): Promise<{ code: number | null; output: string }> =>
  new Promise((resolve) => {
    const child = spawn('npx', ['tsx', 'scripts/reconcile.ts'], { cwd: BACKEND_ROOT, env: process.env });
    let output = '';
    const append = (chunk: Buffer): void => {
      output += chunk.toString('utf8');
    };
    child.stdout.on('data', append);
    child.stderr.on('data', append);
    const timer = setTimeout(() => child.kill('SIGTERM'), RECONCILE_TIMEOUT_MS);
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ code: null, output: `${output}\n${err.message}` });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, output });
    });
  });

const checkReconciliation = async (): Promise<void> => {
  section('ledger: reconciliation (scripts/reconcile.ts)');
  const { code, output } = await runReconcile();
  const ok = check('reconcile exits 0', code === 0, { exitCode: code });
  const clean = check(
    'reconcile reports zero mismatches',
    output.includes('Reconciliation OK') && !/MISMATCH|mismatch\(es\)/.test(output),
  );
  if (!ok || !clean) {
    for (const line of output.trim().split('\n')) console.log(`       | ${line}`);
  }
};

const checkUser = async (session: Session, symbols: string[]): Promise<void> => {
  section(`ledger: wallet for ${session.email}`);
  const balancesRes = await api('GET', '/v1/wallet/balances', { token: session.token });
  const balances = shape('GET /v1/wallet/balances', balancesSchema, balancesRes)?.balances ?? [];
  const listed = balances.map((row) => row.asset).sort();
  check(
    'GET /v1/wallet/balances -> 200 listing every supported asset once',
    balancesRes.status === 200 && JSON.stringify(listed) === JSON.stringify([...symbols].sort()),
    { listed, expected: symbols },
  );
  check(
    'each balance is non-negative and amount matches baseUnits',
    balances.every(
      (row) => BigInt(row.baseUnits) >= 0n && units(row.amount, asAsset(row.asset)) === BigInt(row.baseUnits),
    ),
    balances,
  );

  const txRes = await api('GET', `/v1/wallet/transactions?limit=${PAGE_LIMIT}`, { token: session.token });
  const page = shape('GET /v1/wallet/transactions', walletTransactionsSchema, txRes);
  check(
    'GET /v1/wallet/transactions -> 200 with entries',
    txRes.status === 200 && (page?.transactions.length ?? 0) > 0,
    txRes,
  );
  if (!page) return;
  check(
    'entries are newest first',
    page.transactions.every((tx, i, all) => i === 0 || (all[i - 1]?.createdAt ?? '') >= tx.createdAt),
  );

  if (page.transactions.length >= PAGE_LIMIT) {
    skip('history sums to the balance', `more than ${PAGE_LIMIT} entries; the check reads a single page`);
    return;
  }
  for (const row of balances) {
    const net = page.transactions
      .filter((tx) => tx.asset === row.asset)
      .reduce((sum, tx) => sum + (tx.direction === 'in' ? 1n : -1n) * BigInt(tx.baseUnits), 0n);
    check(`${row.asset}: sum of history entries equals the balance`, net === BigInt(row.baseUnits), {
      history: net.toString(),
      balance: row.baseUnits,
    });
  }
};

export const run = async (): Promise<void> => {
  const sessions = await seedSessions();
  const symbols = (await listAssets()).map((asset) => asset.symbol);
  section('ledger: auth and validation');
  expectStatus(
    'GET /v1/wallet/balances without a token -> 401',
    await api('GET', '/v1/wallet/balances'),
    401,
    'UNAUTHORIZED',
  );
  expectStatus(
    'GET /v1/wallet/transactions without a token -> 401',
    await api('GET', '/v1/wallet/transactions'),
    401,
    'UNAUTHORIZED',
  );
  expectStatus(
    'GET /v1/wallet/transactions?asset=DOGE -> 400',
    await api('GET', '/v1/wallet/transactions?asset=DOGE', { token: sessions[0].token }),
    400,
    'VALIDATION_ERROR',
  );
  for (const session of sessions) await checkUser(session, symbols);
  note('reconcile reads the app .env (DATABASE_URL, FIBER_RPC_URL) directly');
  await checkReconciliation();
};

if (isMain(import.meta.url)) await runScripts([{ name: 'ledger', run }]);
