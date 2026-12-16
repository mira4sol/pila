import { useQuery } from '@tanstack/react-query'
import { userFromEmail } from '#/lib/auth'
import { meQuery } from '#/lib/queries'
import type { KycStatus } from '#/types/api'
import type { User } from '#/types/wallet'

export type CurrentUser = User & { readonly kycStatus: KycStatus }

/** The signed-in user's profile; undefined until it has loaded. */
export const useCurrentUser = (): CurrentUser | undefined => {
  const { data } = useQuery(meQuery)
  if (!data) return undefined
  return { ...userFromEmail(data.email), kycStatus: data.kycStatus }
}
