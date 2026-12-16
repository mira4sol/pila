import { useQueries, useQuery } from '@tanstack/react-query'
import {
  depositToTx,
  mergeActivity,
  offrampToTx,
  parseActivityId,
  transferToTx,
  withExpiry,
} from '#/lib/activity'
import {
  depositQuery,
  depositsQuery,
  offrampQuery,
  offrampsQuery,
  transferQuery,
  transfersQuery,
} from '#/lib/queries'
import { useNow } from '#/stores/clock-store'
import type { Deposit, Offramp, Transfer } from '#/types/api'
import type { Transaction } from '#/types/wallet'

export type ActivityState = {
  /** Newest first; empty until loaded. */
  readonly txs: readonly Transaction[]
  readonly isLoading: boolean
  readonly isError: boolean
  readonly retry: () => void
}

type ListResult<T> = {
  readonly data: T | undefined
  readonly dataUpdatedAt: number
  readonly isError: boolean
  readonly refetch: () => Promise<unknown>
}

const combineActivity = ([deposits, transfers, offramps]: [
  ListResult<readonly Deposit[]>,
  ListResult<readonly Transfer[]>,
  ListResult<readonly Offramp[]>,
]): ActivityState => {
  const results = [deposits, transfers, offramps]
  const ready = results.every((r) => r.data !== undefined)
  return {
    txs: mergeActivity(
      { data: deposits.data ?? [], checkedAt: deposits.dataUpdatedAt },
      { data: transfers.data ?? [], checkedAt: transfers.dataUpdatedAt },
      { data: offramps.data ?? [], checkedAt: offramps.dataUpdatedAt },
    ),
    isLoading: !ready && !results.some((r) => r.isError),
    isError: !ready && results.some((r) => r.isError),
    retry: () => results.forEach((r) => void r.refetch()),
  }
}

/** Deposits, transfers and bank withdrawals as one list, kept fresh by polling. */
export const useActivity = (): ActivityState => {
  const now = useNow()
  const merged = useQueries({
    queries: [depositsQuery, transfersQuery, offrampsQuery],
    combine: combineActivity,
  })
  return { ...merged, txs: merged.txs.map((tx) => withExpiry(tx, now)) }
}

/**
 * One transaction by its activity id, watched closely while it is in flight.
 * Falls back to the list copy until its own request returns.
 */
export const useTransaction = (
  txId: string | null,
): Transaction | undefined => {
  const now = useNow()
  const parsed = txId ? parseActivityId(txId) : null
  const id = parsed?.id ?? ''
  const deposit = useQuery({
    ...depositQuery(id),
    enabled: parsed?.source === 'dep',
  })
  const transfer = useQuery({
    ...transferQuery(id),
    enabled: parsed?.source === 'trf',
  })
  const offramp = useQuery({
    ...offrampQuery(id),
    enabled: parsed?.source === 'off',
  })
  const deposits = useQuery({ ...depositsQuery, enabled: false })
  const transfers = useQuery({ ...transfersQuery, enabled: false })
  const offramps = useQuery({ ...offrampsQuery, enabled: false })
  if (!parsed) return undefined

  const pick = (): Transaction | undefined => {
    switch (parsed.source) {
      case 'dep': {
        const data = deposit.data ?? deposits.data?.find((d) => d.id === id)
        return (
          data &&
          depositToTx(data, deposit.dataUpdatedAt || deposits.dataUpdatedAt)
        )
      }
      case 'trf': {
        const data = transfer.data ?? transfers.data?.find((t) => t.id === id)
        return (
          data &&
          transferToTx(data, transfer.dataUpdatedAt || transfers.dataUpdatedAt)
        )
      }
      case 'off': {
        const data = offramp.data ?? offramps.data?.find((o) => o.id === id)
        return (
          data &&
          offrampToTx(data, offramp.dataUpdatedAt || offramps.dataUpdatedAt)
        )
      }
    }
  }
  const tx = pick()
  return tx && withExpiry(tx, now)
}

/** When the deposit invoices were last checked, for "Checked 3s ago". */
export const useDepositsCheckedAt = (): number => {
  const { dataUpdatedAt } = useQuery(depositsQuery)
  return dataUpdatedAt || Date.now()
}
