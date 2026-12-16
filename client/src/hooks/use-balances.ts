import { useQuery } from '@tanstack/react-query'
import type { Balances } from '#/lib/assets'
import { walletTotalQuery } from '#/lib/queries'
import { balancesOf } from '#/lib/wallet-data'

export type BalancesState = {
  /** undefined until the first load succeeds. */
  readonly balances: Balances | undefined
  readonly isLoading: boolean
  readonly isError: boolean
  readonly retry: () => void
}

export const useBalances = (): BalancesState => {
  const { data, isPending, isError, refetch } = useQuery({
    ...walletTotalQuery,
    select: balancesOf,
  })
  return {
    balances: data,
    isLoading: isPending && !isError,
    isError: isError && !data,
    retry: () => void refetch(),
  }
}
