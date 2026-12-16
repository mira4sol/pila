import { ASSET_SYMBOLS, getAsset, type AssetSymbol } from '../../config/assets.js';
import { config } from '../../config/index.js';
import { fetchUsdNgnRate, fetchUsdPrices, type MarketPrice } from '../../prices/client.js';
import { logger } from '../../utils/logger.js';

/** USD prices are carried as integers scaled by 10^12, so valuation never touches floats. */
export const PRICE_DECIMALS = 12;

export interface AssetUsdPrice {
  /** USD per whole unit, scaled by 10^PRICE_DECIMALS; null when the price is unavailable. */
  scaled: bigint | null;
  source: 'fixed' | 'market';
  /** Percent change over 24 hours (display only): 0 for a fixed price, null when unknown. */
  change24h: number | null;
}

export interface UsdPrices {
  prices: Map<AssetSymbol, AssetUsdPrice>;
  /** When the market prices were fetched; null if they never were. */
  asOf: Date | null;
  /** True when the latest fetch failed and older (or no) market prices are being used. */
  stale: boolean;
}

/** "0.00126104" or "1" -> scaled bigint. Numbers go through toFixed so exponent forms ("1e-7") are handled. */
export const toScaled = (value: string | number): bigint => {
  const text = typeof value === 'number' ? value.toFixed(PRICE_DECIMALS) : value;
  const [whole = '0', fraction = ''] = text.split('.');
  return (
    BigInt(whole) * 10n ** BigInt(PRICE_DECIMALS) +
    BigInt(fraction.slice(0, PRICE_DECIMALS).padEnd(PRICE_DECIMALS, '0'))
  );
};

const MARKET_COINS = new Map<AssetSymbol, string>(
  ASSET_SYMBOLS.flatMap((symbol) => {
    const { price } = getAsset(symbol);
    return price.source === 'market' ? [[symbol, price.coinId] as const] : [];
  }),
);

let cache: { prices: Map<string, MarketPrice>; fetchedAt: number } | undefined;
let inFlight: Promise<void> | undefined;
/** After a failed fetch, wait one cache period before trying again so an outage doesn't slow every request. */
let lastFailureAt = 0;

/** Refreshes market prices; concurrent callers share one request. Failures keep the old cache. */
const refresh = (): Promise<void> => {
  inFlight ??= fetchUsdPrices([...new Set(MARKET_COINS.values())])
    .then((prices) => {
      cache = { prices, fetchedAt: Date.now() };
    })
    .catch((err: unknown) => {
      lastFailureAt = Date.now();
      logger.warn({ err: err instanceof Error ? err.message : String(err) }, 'Price refresh failed');
    })
    .finally(() => {
      inFlight = undefined;
    });
  return inFlight;
};

const CACHE_MS = config.prices.cacheSeconds * 1000;

const isFresh = (): boolean => cache !== undefined && Date.now() - cache.fetchedAt < CACHE_MS;

const shouldRefresh = (): boolean =>
  MARKET_COINS.size > 0 && !isFresh() && Date.now() - lastFailureAt >= CACHE_MS;

export const getUsdPrices = async (): Promise<UsdPrices> => {
  if (shouldRefresh()) await refresh();
  const fresh = isFresh();

  const prices = new Map<AssetSymbol, AssetUsdPrice>(
    ASSET_SYMBOLS.map((symbol) => {
      const { price } = getAsset(symbol);
      if (price.source === 'fixed')
        return [symbol, { scaled: toScaled(price.usd), source: 'fixed', change24h: 0 }];
      const quote = cache?.prices.get(price.coinId);
      return [
        symbol,
        {
          scaled: quote === undefined ? null : toScaled(quote.usd),
          source: 'market',
          change24h: quote?.change24h ?? null,
        },
      ];
    }),
  );
  return {
    prices,
    asOf: cache ? new Date(cache.fetchedAt) : null,
    stale: MARKET_COINS.size > 0 && !fresh,
  };
};

let ngnRate: { scaled: bigint; fetchedAt: number } | undefined;
let ngnInFlight: Promise<void> | undefined;
let ngnLastFailureAt = 0;

const refreshNgnRate = (): Promise<void> => {
  ngnInFlight ??= fetchUsdNgnRate()
    .then((rate) => {
      ngnRate = { scaled: toScaled(rate), fetchedAt: Date.now() };
    })
    .catch((err: unknown) => {
      ngnLastFailureAt = Date.now();
      logger.warn({ err: err instanceof Error ? err.message : String(err) }, 'USD/NGN rate refresh failed');
    })
    .finally(() => {
      ngnInFlight = undefined;
    });
  return ngnInFlight;
};

export interface UsdNgnRate {
  /** NGN per USD, scaled by 10^PRICE_DECIMALS. */
  scaled: bigint;
  asOf: Date;
}

/** Null when no fresh rate is available: money is never priced on a stale FX rate. */
export const getUsdNgnRate = async (): Promise<UsdNgnRate | null> => {
  const fresh = (): boolean => ngnRate !== undefined && Date.now() - ngnRate.fetchedAt < CACHE_MS;
  if (!fresh() && Date.now() - ngnLastFailureAt >= CACHE_MS) await refreshNgnRate();
  return fresh() && ngnRate ? { scaled: ngnRate.scaled, asOf: new Date(ngnRate.fetchedAt) } : null;
};

/** A USD amount scaled by 10^PRICE_DECIMALS -> the NGN amount at `rate`, same scale. */
export const usdToNgnScaled = (usdScaled: bigint, rate: UsdNgnRate): bigint =>
  (usdScaled * rate.scaled) / 10n ** BigInt(PRICE_DECIMALS);
