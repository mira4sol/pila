import { fromApiAsset, toNumber } from '#/lib/api-assets'
import type { Rates } from '#/types/api'
import type { AssetSymbol } from '#/types/wallet'

export type LiveRates = {
  /** Naira per dollar; null when the API has no fresh rate. */
  readonly usdNgn: number | null
  readonly rateAt: number
  readonly prices: Readonly<Record<AssetSymbol, number | null>>
  /** 24h percent change per asset; null when unknown. */
  readonly changes: Readonly<Record<AssetSymbol, number | null>>
}

const NO_VALUES = { sUSD: null, rUSD: null, cWBTC: null, CKB: null } as const

export const toLiveRates = (rates: Rates, fetchedAt: number): LiveRates => ({
  usdNgn: toNumber(rates.usdNgn),
  rateAt: rates.usdNgnAsOf ? Date.parse(rates.usdNgnAsOf) : fetchedAt,
  prices: rates.assets.reduce<Record<AssetSymbol, number | null>>(
    (prices, a) => ({ ...prices, [fromApiAsset(a.asset)]: toNumber(a.usd) }),
    NO_VALUES,
  ),
  changes: rates.assets.reduce<Record<AssetSymbol, number | null>>(
    (changes, a) => ({ ...changes, [fromApiAsset(a.asset)]: a.change24h }),
    NO_VALUES,
  ),
})
