import { useCallback } from 'react'
import { useRates } from '#/hooks/use-rates'
import { ngn, usd } from '#/lib/format'
import { useWalletStore } from '#/stores/wallet-store'

/** Formats a USD value in the user's chosen display currency. */
export const useMoney = (): ((usdValue: number) => string) => {
  const currency = useWalletStore((s) => s.currency)
  const rate = useRates()?.usdNgn ?? null
  return useCallback(
    (value: number) => {
      if (currency === 'USD') return usd(value)
      return rate === null ? '₦—' : ngn(value * rate)
    },
    [currency, rate],
  )
}
