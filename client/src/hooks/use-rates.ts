import { useQuery } from '@tanstack/react-query'
import { useCallback } from 'react'
import { ratesQuery } from '#/lib/queries'
import type { LiveRates } from '#/lib/rates'
import { useWalletStore } from '#/stores/wallet-store'
import type { AssetSymbol } from '#/types/wallet'

export type { LiveRates }

/** Live USD→NGN rate and asset prices from the API (persisted offline); undefined until first load. */
export const useRates = (): LiveRates | undefined => {
  useQuery(ratesQuery)
  return useWalletStore((s) => s.rates) ?? undefined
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
