import { useQuery } from '@tanstack/react-query'
import { userFromEmail } from '#/lib/auth'
import { meQuery } from '#/lib/queries'
import { useUserStore } from '#/stores/user-store'
import type { KycStatus } from '#/types/api'
import type { User } from '#/types/wallet'

export type CurrentUser = User & { readonly kycStatus: KycStatus }

/** The signed-in user's profile (persisted offline); undefined until first load. */
export const useCurrentUser = (): CurrentUser | undefined => {
  useQuery(meQuery)
  const profile = useUserStore((s) => s.profile)
  if (!profile) return undefined
  return { ...userFromEmail(profile.email), kycStatus: profile.kycStatus }
}
