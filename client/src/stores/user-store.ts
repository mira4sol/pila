import { create } from 'zustand'

/* The profile itself is server data: see useCurrentUser. */

type UserState = {
  /** True while the identity check (Dojah) is being started or is open. */
  kycBusy: boolean
  setKycBusy: (busy: boolean) => void
}

export const useUserStore = create<UserState>()((set) => ({
  kycBusy: false,
  setKycBusy: (kycBusy) => set({ kycBusy }),
}))
