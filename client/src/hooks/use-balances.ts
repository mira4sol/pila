import { useQuery } from '@tanstack/react-query'
import type { Balances } from '#/lib/assets'
import { walletTotalQuery } from '#/lib/queries'
import { useWalletStore } from '#/stores/wallet-store'

export type BalancesState = {
  /** undefined until the first load succeeds. */
  readonly balances: Balances | undefined
  readonly isLoading: boolean
  readonly isError: boolean
  readonly retry: () => void
}

export const useBalances = (): BalancesState => {
  const { isPending, isError, refetch } = useQuery(walletTotalQuery)
  const balances = useWalletStore((s) => s.balances)
  return {
    balances: balances ?? undefined,
    isLoading: balances === null && isPending && !isError,
    isError: balances === null && isError,
    retry: () => void refetch(),
  }
}
