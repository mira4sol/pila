import { useQuery } from '@tanstack/react-query'
import { recipientsQuery } from '#/lib/queries'
import { toRecipient } from '#/lib/recipients'
import type { ApiRecipient } from '#/types/api'
import type { Recipient } from '#/types/wallet'

export type RecipientsState = {
  readonly recipients: readonly Recipient[]
  readonly isLoading: boolean
  readonly isError: boolean
  readonly retry: () => void
}

const toRecipients = (list: readonly ApiRecipient[]): Recipient[] =>
  list.map(toRecipient)

/** Saved bank recipients. */
export const useRecipients = (): RecipientsState => {
  const { data, isPending, isError, refetch } = useQuery({
    ...recipientsQuery,
    select: toRecipients,
  })
  return {
    recipients: data ?? [],
    isLoading: isPending,
    isError: isError && !data,
    retry: () => void refetch(),
  }
}
