import { ASSET_SYMBOLS, getAsset, type AssetSymbol } from '../../config/assets.js';
import { db } from '../../db/client.js';
import { getUserBalances, listUserLedgerEntries, type UserLedgerEntry } from '../ledger/ledger.service.js';
import { getUsdNgnRate, getUsdPrices, type UsdNgnRate } from '../prices/prices.service.js';

export const getWalletBalances = async (
  userId: string,
): Promise<{ asset: AssetSymbol; balance: bigint }[]> => {
  const balances = new Map((await getUserBalances(db, userId)).map(({ asset, balance }) => [asset, balance]));
  return ASSET_SYMBOLS.map((asset) => ({ asset, balance: balances.get(asset) ?? 0n }));
};

export const getWalletTransactions = async (
  userId: string,
  options: { asset?: AssetSymbol; limit: number; before?: Date },
): Promise<UserLedgerEntry[]> => listUserLedgerEntries(db, userId, options);

export interface AssetValuation {
  asset: AssetSymbol;
  balance: bigint;
  /** USD per whole unit, scaled by 10^PRICE_DECIMALS; null when no price is available. */
  priceScaled: bigint | null;
  priceSource: 'fixed' | 'market';
  /** balance × price in USD, scaled by 10^PRICE_DECIMALS; null when no price is available. */
  valueScaled: bigint | null;
}

export interface WalletValuation {
  assets: AssetValuation[];
  /** Sum of every priced asset, scaled by 10^PRICE_DECIMALS. */
  totalScaled: bigint;
  /** False when a non-zero balance could not be priced, so the total understates the wallet. */
  complete: boolean;
  pricesAsOf: Date | null;
  pricesStale: boolean;
  /** Null when no fresh USD/NGN rate is available; NGN values are then omitted. */
  usdNgnRate: UsdNgnRate | null;
}

export const getWalletValuation = async (userId: string): Promise<WalletValuation> => {
  const [balances, { prices, asOf, stale }, usdNgnRate] = await Promise.all([
    getWalletBalances(userId),
    getUsdPrices(),
    getUsdNgnRate(),
  ]);
  const assets = balances.map(({ asset, balance }): AssetValuation => {
    const price = prices.get(asset);
    const priceScaled = price?.scaled ?? null;
    return {
      asset,
      balance,
      priceScaled,
      priceSource: price?.source ?? 'market',
      valueScaled:
        priceScaled === null ? null : (balance * priceScaled) / 10n ** BigInt(getAsset(asset).decimals),
    };
  });
  return {
    assets,
    totalScaled: assets.reduce((sum, a) => sum + (a.valueScaled ?? 0n), 0n),
    complete: assets.every((a) => a.valueScaled !== null || a.balance === 0n),
    pricesAsOf: asOf,
    pricesStale: stale,
    usdNgnRate,
  };
};
