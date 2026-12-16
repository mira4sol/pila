import {
  depositToTx,
  offrampToTx,
  parseActivityId,
  transferToTx,
} from '#/lib/activity'
import type { ActivitySource } from '#/lib/activity'
import { fromApiAsset, toNumber } from '#/lib/api-assets'
import type { Balances } from '#/lib/assets'
import {
  depositQuery,
  depositsQuery,
  offrampQuery,
  offrampsQuery,
  recipientsQuery,
  transferQuery,
  transfersQuery,
  walletTotalQuery,
} from '#/lib/queries'
import { queryClient } from '#/lib/query-client'
import { toRecipient } from '#/lib/recipients'
import type { WalletTotal } from '#/types/api'
import type { Recipient, Transaction } from '#/types/wallet'

const EMPTY_BALANCES: Balances = { sUSD: 0, rUSD: 0, cWBTC: 0, CKB: 0 }

export const balancesOf = (total: WalletTotal): Balances =>
  total.assets.reduce<Balances>(
    (balances, a) => ({
      ...balances,
      [fromApiAsset(a.asset)]: toNumber(a.amount) ?? 0,
    }),
    EMPTY_BALANCES,
  )

/* Snapshots of cached server data, for store actions outside React. */

export const readBalances = (): Balances | undefined => {
  const total = queryClient.getQueryData(walletTotalQuery.queryKey)
  return total && balancesOf(total)
}

export const readRecipients = (): Recipient[] =>
  (queryClient.getQueryData(recipientsQuery.queryKey) ?? []).map(toRecipient)

const updatedAt = (key: readonly unknown[]): number =>
  queryClient.getQueryState(key)?.dataUpdatedAt ?? Date.now()

const readDetail = (
  source: ActivitySource,
  id: string,
): Transaction | undefined => {
  switch (source) {
    case 'dep': {
      const { queryKey } = depositQuery(id)
      const data =
        queryClient.getQueryData(queryKey) ??
        queryClient
          .getQueryData(depositsQuery.queryKey)
          ?.find((d) => d.id === id)
      return data && depositToTx(data, updatedAt(queryKey))
    }
    case 'trf': {
      const { queryKey } = transferQuery(id)
      const data =
        queryClient.getQueryData(queryKey) ??
        queryClient
          .getQueryData(transfersQuery.queryKey)
          ?.find((t) => t.id === id)
      return data && transferToTx(data, updatedAt(queryKey))
    }
    case 'off': {
      const { queryKey } = offrampQuery(id)
      const data =
        queryClient.getQueryData(queryKey) ??
        queryClient
          .getQueryData(offrampsQuery.queryKey)
          ?.find((o) => o.id === id)
      return data && offrampToTx(data, updatedAt(queryKey))
    }
  }
}

export const readTransaction = (
  txId: string | null,
): Transaction | undefined => {
  const parsed = txId ? parseActivityId(txId) : null
  return parsed ? readDetail(parsed.source, parsed.id) : undefined
}
