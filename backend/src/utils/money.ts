import { getAsset, type AssetSymbol } from '../config/assets.js';
import { badRequest } from './errors.js';

const DECIMAL_PATTERN = /^(0|[1-9]\d*)(\.\d+)?$/;

/** Parses a display amount ("12.5") into the asset's smallest unit. Rejects excess precision. */
export const toBaseUnits = (display: string, asset: AssetSymbol): bigint => {
  const { decimals } = getAsset(asset);
  if (!DECIMAL_PATTERN.test(display)) throw badRequest(`Invalid amount: ${display}`);
  const [whole = '0', fraction = ''] = display.split('.');
  if (fraction.length > decimals) throw badRequest(`${asset} supports at most ${decimals} decimals`);
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, '0') || '0');
};

export const toDisplay = (baseUnits: bigint, asset: AssetSymbol): string => {
  const { decimals } = getAsset(asset);
  const negative = baseUnits < 0n;
  const abs = negative ? -baseUnits : baseUnits;
  const scale = 10n ** BigInt(decimals);
  const whole = (abs / scale).toString();
  const fraction = (abs % scale).toString().padStart(decimals, '0').replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`;
};

export const toHex = (value: bigint): `0x${string}` => `0x${value.toString(16)}`;

export const fromHex = (value: string): bigint => BigInt(value);

/** A non-negative integer scaled by 10^decimals -> exact decimal string without trailing zeros. */
export const formatScaled = (scaled: bigint, decimals: number): string => {
  const scale = 10n ** BigInt(decimals);
  const fraction = (scaled % scale).toString().padStart(decimals, '0').replace(/0+$/, '');
  return `${scaled / scale}${fraction ? `.${fraction}` : ''}`;
};

/** Minor units (kobo, cents) -> "1234.50". */
export const formatMinorUnits = (minor: bigint): string =>
  `${minor / 100n}.${(minor % 100n).toString().padStart(2, '0')}`;
