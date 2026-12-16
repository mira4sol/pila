import { pool } from '../src/db/client.js';
import { reconcile, type ReconciliationMismatch } from '../src/modules/ledger/reconciliation.service.js';

const describeMismatch = (mismatch: ReconciliationMismatch): string => {
  switch (mismatch.kind) {
    case 'account_balance_drift':
      return `${mismatch.asset} ${mismatch.accountType} account ${mismatch.accountId}: cached ${mismatch.cached} != entries ${mismatch.computed}`;
    case 'node_insolvent':
      return `${mismatch.asset} node holds ${mismatch.nodeHoldings} < node_float ${mismatch.nodeFloat} (short ${mismatch.shortfall})`;
    case 'ledger_not_balanced':
      return `${mismatch.asset} ledger nets to ${mismatch.net}, expected 0`;
  }
};

const run = async (): Promise<boolean> => {
  const report = await reconcile();
  console.table(
    report.assets.map((asset) => ({
      asset: asset.asset,
      node_float: asset.nodeFloat,
      node_holdings: asset.nodeHoldings,
      operator_liquidity: asset.operatorLiquidity,
      ledger_net: asset.ledgerNet,
      status: asset.ok ? 'OK' : 'MISMATCH',
    })),
  );
  if (report.ok) {
    console.log('Reconciliation OK');
    return true;
  }
  console.error(`Reconciliation found ${report.mismatches.length} mismatch(es):`);
  for (const mismatch of report.mismatches) console.error(`  - ${describeMismatch(mismatch)}`);
  return false;
};

try {
  const ok = await run();
  process.exitCode = ok ? 0 : 1;
} catch (err) {
  console.error('Reconciliation failed to run:', err);
  process.exitCode = 1;
} finally {
  await pool.end();
}
