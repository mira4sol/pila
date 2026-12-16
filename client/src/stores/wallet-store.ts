import { create } from 'zustand'
import type { DisplayCurrency } from '#/types/wallet'

/*
 * Balances, activity, recipients and rates are server data, held in the
 * TanStack Query cache (see #/lib/queries). This store keeps only how
 * the wallet is shown.
 */

type WalletState = {
  currency: DisplayCurrency
  setCurrency: (currency: DisplayCurrency) => void
  toggleCurrency: () => void
}

export const useWalletStore = create<WalletState>()((set) => ({
  currency: 'USD',
  setCurrency: (currency) => set({ currency }),
  toggleCurrency: () =>
    set((s) => ({ currency: s.currency === 'USD' ? 'NGN' : 'USD' })),
}))
