import { ASSET_SYMBOLS, type AssetSymbol } from '../../config/assets.js';
import { db } from '../../db/client.js';
import type { AccountType } from '../../db/schema.js';
import { getNodeBalances } from '../../fiber/client.js';
import {
  findAccountsWithBalanceDrift,
  listSystemAccountBalances,
  sumNetBalancesByAsset,
} from '../../repositories/ledger.repository.js';
import { NORMAL_SIDE } from './ledger.types.js';

export type ReconciliationMismatch =
  | {
      kind: 'account_balance_drift';
      accountId: string;
      accountType: AccountType;
      asset: string;
      userId: string | null;
      cached: string;
      computed: string;
    }
  | { kind: 'node_insolvent'; asset: AssetSymbol; nodeFloat: string; nodeHoldings: string; shortfall: string }
  | { kind: 'ledger_not_balanced'; asset: string; net: string };

export interface AssetReconciliation {
  asset: AssetSymbol;
  nodeFloat: string;
  nodeHoldings: string;
  /** Node holdings above what we owe users: the operator's own channel capital. Negative = shortfall. */
  operatorLiquidity: string;
  ledgerNet: string;
  ok: boolean;
}

export interface ReconciliationReport {
  ok: boolean;
  mismatches: ReconciliationMismatch[];
  assets: AssetReconciliation[];
}

const DEBIT_NORMAL_TYPES = (Object.keys(NORMAL_SIDE) as AccountType[]).filter(
  (type) => NORMAL_SIDE[type] === 'debit',
);

export const reconcile = async (): Promise<ReconciliationReport> => {
  const nodeBalances: Record<AssetSymbol, bigint> = await getNodeBalances();
  const [drift, nets, floats] = await Promise.all([
    findAccountsWithBalanceDrift(db, DEBIT_NORMAL_TYPES),
    sumNetBalancesByAsset(db, DEBIT_NORMAL_TYPES),
    listSystemAccountBalances(db, 'node_float'),
  ]);

  const mismatches: ReconciliationMismatch[] = drift.map((row) => ({
    kind: 'account_balance_drift',
    ...row,
  }));

  for (const row of nets) {
    if (BigInt(row.net) !== 0n)
      mismatches.push({ kind: 'ledger_not_balanced', asset: row.asset, net: row.net });
  }

  const floatByAsset = new Map(floats.map((row) => [row.asset, BigInt(row.balance)]));
  const netByAsset = new Map(nets.map((row) => [row.asset, BigInt(row.net)]));

  const assets = ASSET_SYMBOLS.map((asset): AssetReconciliation => {
    const nodeFloat = floatByAsset.get(asset) ?? 0n;
    const nodeHoldings = nodeBalances[asset];
    const ledgerNet = netByAsset.get(asset) ?? 0n;
    const solvent = nodeHoldings >= nodeFloat;
    if (!solvent) {
      mismatches.push({
        kind: 'node_insolvent',
        asset,
        nodeFloat: nodeFloat.toString(),
        nodeHoldings: nodeHoldings.toString(),
        shortfall: (nodeFloat - nodeHoldings).toString(),
      });
    }
    const assetDrift = drift.some((row) => row.asset === asset);
    return {
      asset,
      nodeFloat: nodeFloat.toString(),
      nodeHoldings: nodeHoldings.toString(),
      operatorLiquidity: (nodeHoldings - nodeFloat).toString(),
      ledgerNet: ledgerNet.toString(),
      ok: solvent && ledgerNet === 0n && !assetDrift,
    };
  });

  return { ok: mismatches.length === 0, mismatches, assets };
};
