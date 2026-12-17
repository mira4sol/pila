import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { balancesOf } from '#/lib/assets'
import type { Balances } from '#/lib/assets'
import {
  isFiniteNumber,
  isNullableString,
  isRecord,
  safeJsonStorage,
} from '#/lib/persist'
import {
  isDisplayCurrency,
  isRates,
  isWalletTotal,
} from '#/lib/persist-guards'
import { toLiveRates } from '#/lib/rates'
import type { LiveRates } from '#/lib/rates'
import type { Rates, WalletTotal } from '#/types/api'
import type { DisplayCurrency } from '#/types/wallet'

type PersistedWalletSlice = {
  readonly currency: DisplayCurrency
  readonly ownerId: string | null
  readonly walletTotal: WalletTotal | null
  readonly walletUpdatedAt: number
  readonly rawRates: Rates | null
  readonly ratesUpdatedAt: number
}

type WalletState = PersistedWalletSlice & {
  /** Derived from walletTotal so any page can read asset balances offline. */
  readonly balances: Balances | null
  /** Derived from rawRates + ratesUpdatedAt for offline valuations & 24h changes. */
  readonly rates: LiveRates | null
  setCurrency: (currency: DisplayCurrency) => void
  toggleCurrency: () => void
  setOwner: (ownerId: string) => void
  setWalletTotal: (total: WalletTotal, updatedAt?: number) => void
  setRates: (rates: Rates, updatedAt?: number) => void
  clearWalletData: () => void
}

const EMPTY_PRIVATE_WALLET = {
  ownerId: null,
  walletTotal: null,
  walletUpdatedAt: 0,
  balances: null,
} as const

const hydrateWallet = (
  persisted: unknown,
  current: WalletState,
): WalletState => {
  if (!isRecord(persisted)) return current
  const currency = isDisplayCurrency(persisted.currency)
    ? persisted.currency
    : current.currency
  const ownerId = isNullableString(persisted.ownerId)
    ? persisted.ownerId
    : null
  const walletTotal = isWalletTotal(persisted.walletTotal)
    ? persisted.walletTotal
    : null
  const walletUpdatedAt =
    walletTotal && isFiniteNumber(persisted.walletUpdatedAt)
      ? persisted.walletUpdatedAt
      : 0
  const rawRates = isRates(persisted.rawRates) ? persisted.rawRates : null
  const ratesUpdatedAt =
    rawRates && isFiniteNumber(persisted.ratesUpdatedAt)
      ? persisted.ratesUpdatedAt
      : 0

  return {
    ...current,
    currency,
    ownerId,
    walletTotal,
    walletUpdatedAt,
    balances: walletTotal ? balancesOf(walletTotal) : null,
    rawRates,
    ratesUpdatedAt,
    rates: rawRates ? toLiveRates(rawRates, ratesUpdatedAt) : null,
  }
}

export const useWalletStore = create<WalletState>()(
  persist(
    (set) => ({
      currency: 'USD',
      ...EMPTY_PRIVATE_WALLET,
      rawRates: null,
      ratesUpdatedAt: 0,
      rates: null,

      setCurrency: (currency) => set({ currency }),
      toggleCurrency: () =>
        set((s) => ({ currency: s.currency === 'USD' ? 'NGN' : 'USD' })),
      setOwner: (ownerId) =>
        set((s) =>
          s.ownerId !== null && s.ownerId !== ownerId
            ? { ...EMPTY_PRIVATE_WALLET, ownerId }
            : { ownerId },
        ),
      setWalletTotal: (walletTotal, updatedAt = Date.now()) =>
        set({
          walletTotal,
          walletUpdatedAt: updatedAt,
          balances: balancesOf(walletTotal),
        }),
      setRates: (rawRates, updatedAt = Date.now()) =>
        set({
          rawRates,
          ratesUpdatedAt: updatedAt,
          rates: toLiveRates(rawRates, updatedAt),
        }),
      clearWalletData: () => set(EMPTY_PRIVATE_WALLET),
    }),
    {
      name: 'pila-wallet',
      version: 1,
      storage: safeJsonStorage,
      partialize: (s): PersistedWalletSlice => ({
        currency: s.currency,
        ownerId: s.ownerId,
        walletTotal: s.walletTotal,
        walletUpdatedAt: s.walletUpdatedAt,
        rawRates: s.rawRates,
        ratesUpdatedAt: s.ratesUpdatedAt,
      }),
      merge: hydrateWallet,
    },
  ),
)
