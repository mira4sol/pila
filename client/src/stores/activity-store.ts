import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { activityId, mergeActivity } from '#/lib/activity'
import {
  isArrayOf,
  isFiniteNumber,
  isNullableString,
  isRecord,
  safeJsonStorage,
} from '#/lib/persist'
import {
  isDeposit,
  isFaucetClaim,
  isL1Deposit,
  isOfframp,
  isTransfer,
} from '#/lib/persist-guards'
import type {
  Deposit,
  FaucetClaim,
  L1Deposit,
  Offramp,
  Transfer,
} from '#/types/api'
import type { Transaction } from '#/types/wallet'

type PersistedActivitySlice = {
  readonly ownerId: string | null
  readonly deposits: readonly Deposit[]
  readonly depositsUpdatedAt: number
  readonly l1Deposits: readonly L1Deposit[]
  readonly l1DepositsUpdatedAt: number
  readonly faucetClaims: readonly FaucetClaim[]
  readonly faucetClaimsUpdatedAt: number
  readonly transfers: readonly Transfer[]
  readonly transfersUpdatedAt: number
  readonly offramps: readonly Offramp[]
  readonly offrampsUpdatedAt: number
}

type ActivityStoreState = PersistedActivitySlice & {
  /** Per-item poll timestamps so detail views show accurate "Checked Xs ago". */
  readonly checkedAtById: Readonly<Record<string, number | undefined>>
  /** Merged deposits, L1 deposits, transfers and off-ramps, newest first. */
  readonly transactions: readonly Transaction[]
  setOwner: (ownerId: string) => void
  setDeposits: (deposits: readonly Deposit[], updatedAt?: number) => void
  setL1Deposits: (deposits: readonly L1Deposit[], updatedAt?: number) => void
  setFaucetClaims: (claims: readonly FaucetClaim[], updatedAt?: number) => void
  setTransfers: (transfers: readonly Transfer[], updatedAt?: number) => void
  setOfframps: (offramps: readonly Offramp[], updatedAt?: number) => void
  upsertDeposit: (deposit: Deposit, updatedAt?: number) => void
  upsertL1Deposit: (deposit: L1Deposit, updatedAt?: number) => void
  upsertFaucetClaim: (claim: FaucetClaim, updatedAt?: number) => void
  upsertTransfer: (transfer: Transfer, updatedAt?: number) => void
  upsertOfframp: (offramp: Offramp, updatedAt?: number) => void
  clearActivity: () => void
}

const EMPTY_ACTIVITY: PersistedActivitySlice &
  Pick<ActivityStoreState, 'checkedAtById' | 'transactions'> = {
  ownerId: null,
  deposits: [],
  depositsUpdatedAt: 0,
  l1Deposits: [],
  l1DepositsUpdatedAt: 0,
  faucetClaims: [],
  faucetClaimsUpdatedAt: 0,
  transfers: [],
  transfersUpdatedAt: 0,
  offramps: [],
  offrampsUpdatedAt: 0,
  checkedAtById: {},
  transactions: [],
}

const buildTransactions = (
  slice: Pick<
    PersistedActivitySlice,
    | 'deposits'
    | 'depositsUpdatedAt'
    | 'l1Deposits'
    | 'l1DepositsUpdatedAt'
    | 'faucetClaims'
    | 'faucetClaimsUpdatedAt'
    | 'transfers'
    | 'transfersUpdatedAt'
    | 'offramps'
    | 'offrampsUpdatedAt'
  >,
  checkedAtById: Readonly<Record<string, number | undefined>>,
): readonly Transaction[] => {
  const merged = mergeActivity(
    { data: slice.deposits, checkedAt: slice.depositsUpdatedAt },
    { data: slice.l1Deposits, checkedAt: slice.l1DepositsUpdatedAt },
    { data: slice.faucetClaims, checkedAt: slice.faucetClaimsUpdatedAt },
    { data: slice.transfers, checkedAt: slice.transfersUpdatedAt },
    { data: slice.offramps, checkedAt: slice.offrampsUpdatedAt },
  )
  return merged.map((tx) => {
    const detailAt = checkedAtById[tx.id]
    return detailAt !== undefined && detailAt > tx.checkedAt
      ? { ...tx, checkedAt: detailAt }
      : tx
  })
}

const upsertItem = <T extends { readonly id: string }>(
  list: readonly T[],
  item: T,
): readonly T[] =>
  list.some((existing) => existing.id === item.id)
    ? list.map((existing) => (existing.id === item.id ? item : existing))
    : [item, ...list]

const hydrateActivity = (
  persisted: unknown,
  current: ActivityStoreState,
): ActivityStoreState => {
  if (!isRecord(persisted)) return current
  const ownerId = isNullableString(persisted.ownerId) ? persisted.ownerId : null
  const deposits = isArrayOf(persisted.deposits, isDeposit)
    ? persisted.deposits
    : []
  const depositsUpdatedAt = isFiniteNumber(persisted.depositsUpdatedAt)
    ? persisted.depositsUpdatedAt
    : 0
  const l1Deposits = isArrayOf(persisted.l1Deposits, isL1Deposit)
    ? persisted.l1Deposits
    : []
  const l1DepositsUpdatedAt = isFiniteNumber(persisted.l1DepositsUpdatedAt)
    ? persisted.l1DepositsUpdatedAt
    : 0
  const faucetClaims = isArrayOf(persisted.faucetClaims, isFaucetClaim)
    ? persisted.faucetClaims
    : []
  const faucetClaimsUpdatedAt = isFiniteNumber(persisted.faucetClaimsUpdatedAt)
    ? persisted.faucetClaimsUpdatedAt
    : 0
  const transfers = isArrayOf(persisted.transfers, isTransfer)
    ? persisted.transfers
    : []
  const transfersUpdatedAt = isFiniteNumber(persisted.transfersUpdatedAt)
    ? persisted.transfersUpdatedAt
    : 0
  const offramps = isArrayOf(persisted.offramps, isOfframp)
    ? persisted.offramps
    : []
  const offrampsUpdatedAt = isFiniteNumber(persisted.offrampsUpdatedAt)
    ? persisted.offrampsUpdatedAt
    : 0

  const slice: PersistedActivitySlice = {
    ownerId,
    deposits,
    depositsUpdatedAt,
    l1Deposits,
    l1DepositsUpdatedAt,
    faucetClaims,
    faucetClaimsUpdatedAt,
    transfers,
    transfersUpdatedAt,
    offramps,
    offrampsUpdatedAt,
  }

  return {
    ...current,
    ...slice,
    checkedAtById: {},
    transactions: buildTransactions(slice, {}),
  }
}

export const useActivityStore = create<ActivityStoreState>()(
  persist(
    (set) => ({
      ...EMPTY_ACTIVITY,

      setOwner: (ownerId) =>
        set((s) =>
          s.ownerId !== null && s.ownerId !== ownerId
            ? { ...EMPTY_ACTIVITY, ownerId }
            : { ownerId },
        ),

      setDeposits: (deposits, updatedAt = Date.now()) =>
        set((s) => {
          const next = { ...s, deposits, depositsUpdatedAt: updatedAt }
          return {
            deposits,
            depositsUpdatedAt: updatedAt,
            transactions: buildTransactions(next, s.checkedAtById),
          }
        }),

      setL1Deposits: (l1Deposits, updatedAt = Date.now()) =>
        set((s) => {
          const next = { ...s, l1Deposits, l1DepositsUpdatedAt: updatedAt }
          return {
            l1Deposits,
            l1DepositsUpdatedAt: updatedAt,
            transactions: buildTransactions(next, s.checkedAtById),
          }
        }),

      setFaucetClaims: (faucetClaims, updatedAt = Date.now()) =>
        set((s) => {
          const next = { ...s, faucetClaims, faucetClaimsUpdatedAt: updatedAt }
          return {
            faucetClaims,
            faucetClaimsUpdatedAt: updatedAt,
            transactions: buildTransactions(next, s.checkedAtById),
          }
        }),

      setTransfers: (transfers, updatedAt = Date.now()) =>
        set((s) => {
          const next = { ...s, transfers, transfersUpdatedAt: updatedAt }
          return {
            transfers,
            transfersUpdatedAt: updatedAt,
            transactions: buildTransactions(next, s.checkedAtById),
          }
        }),

      setOfframps: (offramps, updatedAt = Date.now()) =>
        set((s) => {
          const next = { ...s, offramps, offrampsUpdatedAt: updatedAt }
          return {
            offramps,
            offrampsUpdatedAt: updatedAt,
            transactions: buildTransactions(next, s.checkedAtById),
          }
        }),

      upsertDeposit: (deposit, updatedAt = Date.now()) =>
        set((s) => {
          const deposits = upsertItem(s.deposits, deposit)
          const checkedAtById = {
            ...s.checkedAtById,
            [activityId('dep', deposit.id)]: updatedAt,
          }
          const next = { ...s, deposits }
          return {
            deposits,
            checkedAtById,
            transactions: buildTransactions(next, checkedAtById),
          }
        }),

      upsertL1Deposit: (deposit, updatedAt = Date.now()) =>
        set((s) => {
          const l1Deposits = upsertItem(s.l1Deposits, deposit)
          const checkedAtById = {
            ...s.checkedAtById,
            [activityId('dl1', deposit.id)]: updatedAt,
          }
          const next = { ...s, l1Deposits }
          return {
            l1Deposits,
            checkedAtById,
            transactions: buildTransactions(next, checkedAtById),
          }
        }),

      upsertFaucetClaim: (claim, updatedAt = Date.now()) =>
        set((s) => {
          const faucetClaims = upsertItem(s.faucetClaims, claim)
          const checkedAtById = {
            ...s.checkedAtById,
            [activityId('fct', claim.id)]: updatedAt,
          }
          const next = { ...s, faucetClaims }
          return {
            faucetClaims,
            checkedAtById,
            transactions: buildTransactions(next, checkedAtById),
          }
        }),

      upsertTransfer: (transfer, updatedAt = Date.now()) =>
        set((s) => {
          const transfers = upsertItem(s.transfers, transfer)
          const checkedAtById = {
            ...s.checkedAtById,
            [activityId('trf', transfer.id)]: updatedAt,
          }
          const next = { ...s, transfers }
          return {
            transfers,
            checkedAtById,
            transactions: buildTransactions(next, checkedAtById),
          }
        }),

      upsertOfframp: (offramp, updatedAt = Date.now()) =>
        set((s) => {
          const offramps = upsertItem(s.offramps, offramp)
          const checkedAtById = {
            ...s.checkedAtById,
            [activityId('off', offramp.id)]: updatedAt,
          }
          const next = { ...s, offramps }
          return {
            offramps,
            checkedAtById,
            transactions: buildTransactions(next, checkedAtById),
          }
        }),

      clearActivity: () => set(EMPTY_ACTIVITY),
    }),
    {
      name: 'pila-activity',
      version: 1,
      storage: safeJsonStorage,
      partialize: (s): PersistedActivitySlice => ({
        ownerId: s.ownerId,
        deposits: s.deposits,
        depositsUpdatedAt: s.depositsUpdatedAt,
        l1Deposits: s.l1Deposits,
        l1DepositsUpdatedAt: s.l1DepositsUpdatedAt,
        faucetClaims: s.faucetClaims,
        faucetClaimsUpdatedAt: s.faucetClaimsUpdatedAt,
        transfers: s.transfers,
        transfersUpdatedAt: s.transfersUpdatedAt,
        offramps: s.offramps,
        offrampsUpdatedAt: s.offrampsUpdatedAt,
      }),
      merge: hydrateActivity,
    },
  ),
)

/**
 * True once the Fiber deposit, transfer and off-ramp lists have loaded at least once (including
 * hydrated cache). L1 deposits are not required: a server with L1 turned off has none.
 */
export const hasLoadedActivity = (
  state: Pick<
    ActivityStoreState,
    'depositsUpdatedAt' | 'transfersUpdatedAt' | 'offrampsUpdatedAt'
  >,
): boolean =>
  state.depositsUpdatedAt > 0 &&
  state.transfersUpdatedAt > 0 &&
  state.offrampsUpdatedAt > 0

export const findTransactionById = (
  transactions: readonly Transaction[],
  txId: string | null,
): Transaction | undefined =>
  txId ? transactions.find((tx) => tx.id === txId) : undefined
