import { useMoney } from '#/hooks/use-money'
import { totalUsd } from '#/lib/assets'
import { useWalletStore } from '#/stores/wallet-store'

/** Total wallet value in the display currency. */
export const useTotalBalance = (): string => {
  const total = useWalletStore((s) => totalUsd(s.balances))
  return useMoney()(total)
}
