import { useQuery } from '@tanstack/react-query'
import { useCallback } from 'react'
import { fromApiAsset, toNumber } from '#/lib/api-assets'
import { ratesQuery } from '#/lib/queries'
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

const toLiveRates = (rates: Rates, fetchedAt: number): LiveRates => ({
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

/** Live USD→NGN rate and asset prices from the API; undefined while loading. */
export const useRates = (): LiveRates | undefined => {
  const { data, dataUpdatedAt } = useQuery(ratesQuery)
  return data && toLiveRates(data, dataUpdatedAt)
}

/** Converts an asset amount to dollars at the live price (0 until prices load). */
export const useUsdValue = (): ((
  amount: number,
  asset: AssetSymbol,
) => number) => {
  const prices = useRates()?.prices
  return useCallback(
    (amount: number, asset: AssetSymbol) => amount * (prices?.[asset] ?? 0),
    [prices],
  )
}
