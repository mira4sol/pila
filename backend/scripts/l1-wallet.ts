import { getLockBalances } from '../src/ckb/client.js';
import { hotWalletSigner, l1Enabled, signerAddress } from '../src/ckb/wallet.js';
import { ASSET_SYMBOLS } from '../src/config/assets.js';
import { pool } from '../src/db/client.js';
import { getL1Holdings } from '../src/modules/l1/l1.service.js';
import { toBaseUnits, toDisplay } from '../src/utils/money.js';
import { argValue, hasFlag } from './verify/lib/args.js';
import {
  ckbBalanceOf,
  ensureTestPayer,
  payerAddress,
  payerKeyPath,
  sendCkb,
  testPayer,
} from './verify/lib/l1-payer.js';

const USAGE = `Usage: npm run l1:wallet -- [--new-payer] [--fund-hot=<CKB>]

Shows Pila's L1 hot wallet (address, on-chain balances, what it holds for users) and the local
test payer wallet used by the L1 scripts.
  --new-payer       create .local/l1-test-payer.key if there is none (then fund it at https://faucet.nervos.org)
  --fund-hot=<CKB>  send CKB from the test payer to the hot wallet (operator capital for withdrawals)`;

const main = async (): Promise<void> => {
  if (hasFlag('help')) {
    console.log(USAGE);
    return;
  }
  if (!l1Enabled()) throw new Error('L1_WALLET_SEED is not set in .env; L1 is off');
  const { address, lock } = await signerAddress(hotWalletSigner());
  const [onChain, holdings] = await Promise.all([getLockBalances(lock), getL1Holdings()]);
  console.log(`Hot wallet  ${address}`);
  for (const asset of ASSET_SYMBOLS) {
    const held = holdings?.assets[asset] ?? 0n;
    console.log(
      `  ${asset.padEnd(6)} on chain ${toDisplay(onChain.assets[asset], asset).padStart(14)}   incl. unswept deposits ${toDisplay(held, asset)}`,
    );
  }

  const payer = hasFlag('new-payer') ? await ensureTestPayer() : await testPayer();
  if (!payer) {
    console.log(`\nNo test payer key (${payerKeyPath()}); create one with --new-payer`);
    return;
  }
  const payerAddr = await payerAddress(payer);
  console.log(`\nTest payer  ${payerAddr}\n  CKB    ${toDisplay(await ckbBalanceOf(payerAddr), 'CKB')}`);

  const fund = argValue('fund-hot');
  if (fund) {
    const txHash = await sendCkb(payer, address, toBaseUnits(fund, 'CKB'));
    console.log(`\nSent ${fund} CKB to the hot wallet: ${txHash}`);
  }
};

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
