import type { Request, Response } from 'express';
import { ASSET_SYMBOLS } from '../../config/assets.js';
import { formatScaled } from '../../utils/money.js';
import { getUsdNgnRate, getUsdPrices, PRICE_DECIMALS, usdToNgnScaled } from './prices.service.js';

const exact = (scaled: bigint): string => formatScaled(scaled, PRICE_DECIMALS);

/** What 1 USD and 1 unit of each asset are worth in NGN, for showing values before a cash out. */
export const getRates = async (_req: Request, res: Response): Promise<void> => {
  const [{ prices, asOf, stale }, ngn] = await Promise.all([getUsdPrices(), getUsdNgnRate()]);
  res.json({
    usdNgn: ngn ? exact(ngn.scaled) : null,
    usdNgnAsOf: ngn?.asOf.toISOString() ?? null,
    pricesAsOf: asOf?.toISOString() ?? null,
    pricesStale: stale,
    assets: ASSET_SYMBOLS.map((asset) => {
      const price = prices.get(asset);
      const usd = price?.scaled ?? null;
      return {
        asset,
        usd: usd === null ? null : exact(usd),
        ngn: usd === null || !ngn ? null : exact(usdToNgnScaled(usd, ngn)),
        source: price?.source ?? 'market',
        change24h: price?.change24h ?? null,
      };
    }),
  });
};
