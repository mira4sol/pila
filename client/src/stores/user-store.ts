import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { isRecord, safeJsonStorage } from '#/lib/persist'
import { isUserProfile } from '#/lib/persist-guards'
import type { UserProfile } from '#/types/api'

type PersistedUserSlice = {
  readonly profile: UserProfile | null
}

type UserState = PersistedUserSlice & {
  /** True while the identity check (Dojah) is being started or is open. */
  readonly kycBusy: boolean
  setProfile: (profile: UserProfile) => void
  clearProfile: () => void
  setKycBusy: (busy: boolean) => void
}

const hydrateUser = (persisted: unknown, current: UserState): UserState => {
  if (!isRecord(persisted)) return current
  const profile = isUserProfile(persisted.profile) ? persisted.profile : null
  return { ...current, profile }
}

export const useUserStore = create<UserState>()(
  persist(
    (set) => ({
      profile: null,
      kycBusy: false,
      setProfile: (profile) => set({ profile }),
      clearProfile: () => set({ profile: null }),
      setKycBusy: (kycBusy) => set({ kycBusy }),
    }),
    {
      name: 'pila-user',
      version: 1,
      storage: safeJsonStorage,
      partialize: (s): PersistedUserSlice => ({ profile: s.profile }),
      merge: hydrateUser,
    },
  ),
)
