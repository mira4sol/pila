import { useCallback } from 'react'
import { ngn, usd } from '#/lib/format'
import { useWalletStore } from '#/stores/wallet-store'

/** Formats a USD value in the user's chosen display currency. */
export const useMoney = (): ((usdValue: number) => string) => {
  const currency = useWalletStore((s) => s.currency)
  const rate = useWalletStore((s) => s.rate)
  return useCallback(
    (value: number) => (currency === 'NGN' ? ngn(value * rate) : usd(value)),
    [currency, rate],
  )
}
