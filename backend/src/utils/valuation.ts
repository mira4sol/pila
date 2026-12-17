import { getAsset, type AssetSymbol } from '../config/assets.js';
import { PRICE_DECIMALS, usdToNgnScaled, type AssetUsdPrice, type UsdNgnRate } from '../modules/prices/prices.service.js';
import { formatScaled } from './money.js';

const PRICE_SCALE = 10n ** BigInt(PRICE_DECIMALS);
const CENT_SCALE = PRICE_SCALE / 100n;

/** A scaled USD or NGN amount -> "1234.57", rounded half-up to two decimals. */
export const toTwoDecimals = (scaled: bigint): string => {
  const cents = (scaled + CENT_SCALE / 2n) / CENT_SCALE;
  return `${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`;
};

/** Scaled price -> exact decimal string without trailing zeros: "0.00126104", "1", "44018". */
export const exactPrice = (scaled: bigint): string => formatScaled(scaled, PRICE_DECIMALS);

/** Base-unit balance × scaled USD price -> scaled USD value, or null when unpriced. */
export const valueBalanceScaled = (
  balance: bigint,
  asset: AssetSymbol,
  price: AssetUsdPrice | undefined,
): bigint | null => {
  const priceScaled = price?.scaled ?? null;
  if (priceScaled === null) return null;
  return (balance * priceScaled) / 10n ** BigInt(getAsset(asset).decimals);
};

/** Converts a scaled USD figure to formatted NGN when a fresh FX rate is available. */
export const formatUsdInNgn = (
  usdScaled: bigint | null,
  rate: UsdNgnRate | null,
  format: (scaled: bigint) => string = toTwoDecimals,
): string | null => (usdScaled === null || rate === null ? null : format(usdToNgnScaled(usdScaled, rate)));

/** Percentage share (0–100, 1 decimal place) of `part` within `total` using integer math. */
export const computeSharePercent = (part: bigint | null, total: bigint): number => {
  if (part === null || part <= 0n || total <= 0n) return 0;
  const tenths = Number((part * 1000n + total / 2n) / total);
  return Math.min(100, tenths / 10);
};
