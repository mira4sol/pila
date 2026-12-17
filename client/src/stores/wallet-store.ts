import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { ASSETS, balancesOf } from '#/lib/assets'
import type { Balances } from '#/lib/assets'
import { fromApiAsset, toNumber } from '#/lib/api-assets'
import {
  isBoolean,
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
import type { ApiAssetSymbol, Rates, WalletTotal } from '#/types/api'
import type { DisplayCurrency } from '#/types/wallet'

type PersistedWalletSlice = {
  readonly currency: DisplayCurrency
  readonly showMobileRateCard: boolean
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
  setShowMobileRateCard: (show: boolean) => void
  setOwner: (ownerId: string) => void
  setWalletTotal: (total: WalletTotal, updatedAt?: number) => void
  applyOfflineDebit: (asset: ApiAssetSymbol, amount: number) => void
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
  const showMobileRateCard = isBoolean(persisted.showMobileRateCard)
    ? persisted.showMobileRateCard
    : current.showMobileRateCard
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
    showMobileRateCard,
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
      showMobileRateCard: false,
      ...EMPTY_PRIVATE_WALLET,
      rawRates: null,
      ratesUpdatedAt: 0,
      rates: null,

      setCurrency: (currency) => set({ currency }),
      toggleCurrency: () =>
        set((s) => ({ currency: s.currency === 'USD' ? 'NGN' : 'USD' })),
      setShowMobileRateCard: (showMobileRateCard) =>
        set({ showMobileRateCard }),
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
      applyOfflineDebit: (apiAsset, debitAmount) =>
        set((s) => {
          if (!s.walletTotal || !(debitAmount > 0)) return s
          const symbol = fromApiAsset(apiAsset)
          const { decimals } = ASSETS[symbol]
          const nextAssets = s.walletTotal.assets.map((entry) => {
            if (entry.asset !== apiAsset) return entry
            const current = toNumber(entry.amount) ?? 0
            const nextVal = Math.max(0, current - debitAmount)
            const nextAmount = Number(nextVal.toFixed(decimals)).toString()
            const priceUsd = toNumber(entry.priceUsd)
            const priceNgn = toNumber(entry.priceNgn)
            return {
              ...entry,
              amount: nextAmount,
              valueUsd:
                priceUsd !== null ? (nextVal * priceUsd).toFixed(2) : entry.valueUsd,
              valueNgn:
                priceNgn !== null ? (nextVal * priceNgn).toFixed(2) : entry.valueNgn,
            }
          })
          const nextTotalUsd = nextAssets.reduce(
            (sum, a) => sum + (toNumber(a.valueUsd) ?? 0),
            0,
          )
          const nextWalletTotal: WalletTotal = {
            ...s.walletTotal,
            totalUsd: nextTotalUsd.toFixed(2),
            assets: nextAssets,
          }
          return {
            walletTotal: nextWalletTotal,
            walletUpdatedAt: Date.now(),
            balances: balancesOf(nextWalletTotal),
          }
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
        showMobileRateCard: s.showMobileRateCard,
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
