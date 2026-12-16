import { z } from 'zod';
import { config } from '../config/index.js';

const TIMEOUT_MS = 5_000;

const simplePriceSchema = z.record(z.string(), z.object({ usd: z.number().nonnegative() }));

/** The only module that calls the price API (CoinGecko `simple/price`). Returns USD per coin id. */
export const fetchUsdPrices = async (coinIds: string[]): Promise<Map<string, number>> => {
  const url = new URL(`${config.prices.apiUrl}/simple/price`);
  url.searchParams.set('ids', coinIds.join(','));
  url.searchParams.set('vs_currencies', 'usd');

  const response = await fetch(url, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Price API responded ${response.status}`);
  const body = simplePriceSchema.parse(await response.json());
  return new Map(Object.entries(body).map(([id, { usd }]) => [id, usd]));
};
