import { getAsset, type AssetSymbol } from '../config/assets.js';
import { toDisplay } from '../utils/money.js';

/** "1234.5" -> "1,234.50": grouped, at least two decimals, never more than the asset has. */
export const formatAmount = (baseUnits: bigint, asset: AssetSymbol): string => {
  const [whole = '0', fraction = ''] = toDisplay(baseUnits, asset).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const padded = fraction.padEnd(Math.min(getAsset(asset).decimals, 2), '0');
  return padded ? `${grouped}.${padded}` : grouped;
};

const DATE_FORMAT = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'UTC',
});

/** "15 Dec 2026, 20:26 UTC". Users span several time zones, so the zone is always stated. */
export const formatDateTime = (date: Date): string => `${DATE_FORMAT.format(date)} UTC`;

/** Keeps the start and end of a long id, hash or invoice: "fibt5000…4gdq". */
export const shorten = (value: string, head = 10, tail = 6): string =>
  value.length <= head + tail + 1 ? value : `${value.slice(0, head)}…${value.slice(-tail)}`;
