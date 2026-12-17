import type { Balances } from '#/lib/assets'
import { recipientsQuery } from '#/lib/queries'
import { queryClient } from '#/lib/query-client'
import { toRecipient } from '#/lib/recipients'
import { findTransactionById, useActivityStore } from '#/stores/activity-store'
import { useWalletStore } from '#/stores/wallet-store'
import type { Recipient, Transaction } from '#/types/wallet'

/* Snapshots of wallet and activity data for store actions outside React. */

export const readBalances = (): Balances | undefined =>
  useWalletStore.getState().balances ?? undefined

export const readRecipients = (): Recipient[] =>
  (queryClient.getQueryData(recipientsQuery.queryKey) ?? []).map(toRecipient)

export const readTransaction = (txId: string | null): Transaction | undefined =>
  findTransactionById(useActivityStore.getState().transactions, txId)
