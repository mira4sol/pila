import { create } from 'zustand'
import { userFromEmail } from '#/lib/auth'
import { SAMPLE_USER } from '#/lib/seed'
import { useSessionStore } from '#/stores/session-store'
import type { User } from '#/types/wallet'

type UserState = {
  user: User
  kycVerified: boolean
  kycBusy: boolean
  /** Whether the Settings "Demo tools" section renders open. */
  demoOpen: boolean
  setUser: (user: User) => void
  setKycVerified: (verified: boolean) => void
  setKycBusy: (busy: boolean) => void
  setDemoOpen: (open: boolean) => void
  resetKyc: () => void
}

export const useUserStore = create<UserState>()((set) => ({
  // The session store rehydrates synchronously, so a reload keeps the profile.
  user: userFromEmail(useSessionStore.getState().email ?? SAMPLE_USER.email),
  kycVerified: true,
  kycBusy: false,
  demoOpen: false,
  setUser: (user) => set({ user }),
  setKycVerified: (kycVerified) => set({ kycVerified }),
  setKycBusy: (kycBusy) => set({ kycBusy }),
  setDemoOpen: (demoOpen) => set({ demoOpen }),
  resetKyc: () => set({ kycVerified: true, kycBusy: false }),
}))
