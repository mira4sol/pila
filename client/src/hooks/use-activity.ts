import { useQueries, useQuery } from '@tanstack/react-query'
import { parseActivityId, withExpiry } from '#/lib/activity'
import {
  depositQuery,
  depositsQuery,
  faucetClaimQuery,
  faucetClaimsQuery,
  l1DepositQuery,
  l1DepositsQuery,
  offrampQuery,
  offrampsQuery,
  transferQuery,
  transfersQuery,
} from '#/lib/queries'
import {
  findTransactionById,
  hasLoadedActivity,
  useActivityStore,
} from '#/stores/activity-store'
import { useNow } from '#/stores/clock-store'
import type { Transaction } from '#/types/wallet'

export type ActivityState = {
  /** Newest first; empty until loaded. */
  readonly txs: readonly Transaction[]
  readonly isLoading: boolean
  readonly isError: boolean
  readonly retry: () => void
}

type QueryStatusSummary = {
  readonly isError: boolean
  readonly retry: () => void
}

const combineStatus = (
  results: readonly {
    readonly isError: boolean
    readonly refetch: () => Promise<unknown>
  }[],
): QueryStatusSummary => ({
  isError: results.some((r) => r.isError),
  retry: () => results.forEach((r) => void r.refetch()),
})

/** Deposits (Fiber and L1), transfers and bank withdrawals as one persisted list, kept fresh by polling. */
export const useActivity = (): ActivityState => {
  const now = useNow()
  const { isError, retry } = useQueries({
    queries: [depositsQuery, transfersQuery, offrampsQuery],
    combine: combineStatus,
  })
  // Polled with the rest, but kept out of the error state: L1 or faucet may be unavailable on some builds.
  useQuery(l1DepositsQuery)
  useQuery(faucetClaimsQuery)
  const transactions = useActivityStore((s) => s.transactions)
  const hasLoaded = useActivityStore(hasLoadedActivity)
  return {
    txs: transactions.map((tx) => withExpiry(tx, now)),
    isLoading: !hasLoaded && !isError,
    isError: !hasLoaded && isError,
    retry,
  }
}

/**
 * One transaction by its activity id, watched closely while it is in flight.
 * Reads from the persisted activity store so details stay available offline.
 */
export const useTransaction = (
  txId: string | null,
): Transaction | undefined => {
  const now = useNow()
  const parsed = txId ? parseActivityId(txId) : null
  const id = parsed?.id ?? ''
  useQuery({
    ...depositQuery(id),
    enabled: parsed?.source === 'dep',
  })
  useQuery({
    ...l1DepositQuery(id),
    enabled: parsed?.source === 'dl1',
  })
  useQuery({
    ...faucetClaimQuery(id),
    enabled: parsed?.source === 'fct',
  })
  useQuery({
    ...transferQuery(id),
    enabled: parsed?.source === 'trf',
  })
  useQuery({
    ...offrampQuery(id),
    enabled: parsed?.source === 'off',
  })
  const tx = useActivityStore((s) => findTransactionById(s.transactions, txId))
  return tx && withExpiry(tx, now)
}

/** When the deposit invoices were last checked, for "Checked 3s ago". */
export const useDepositsCheckedAt = (): number => {
  useQuery(depositsQuery)
  const updatedAt = useActivityStore((s) => s.depositsUpdatedAt)
  return updatedAt || Date.now()
}
