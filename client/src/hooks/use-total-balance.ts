import { useQuery } from '@tanstack/react-query'
import { toNumber } from '#/lib/api-assets'
import { ngn, usd } from '#/lib/format'
import { walletTotalQuery } from '#/lib/queries'
import { useWalletStore } from '#/stores/wallet-store'

/** Total wallet value in the display currency, as the API values it; null while loading. */
export const useTotalBalance = (): string | null => {
  useQuery(walletTotalQuery)
  const currency = useWalletStore((s) => s.currency)
  const walletTotal = useWalletStore((s) => s.walletTotal)
  if (!walletTotal) return null
  if (currency === 'USD') return usd(toNumber(walletTotal.totalUsd) ?? 0)
  const total = toNumber(walletTotal.totalNgn)
  return total === null ? '₦—' : ngn(total)
}
