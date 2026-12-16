import { create } from 'zustand'
import type { Balances } from '#/lib/assets'
import {
  SAMPLE_RATE,
  seedBalances,
  seedRecipients,
  seedTransactions,
} from '#/lib/seed'
import type {
  AssetSymbol,
  DisplayCurrency,
  Recipient,
  Transaction,
} from '#/types/wallet'

type WalletData = {
  balances: Balances
  txs: Transaction[]
  recipients: Recipient[]
  rate: number
  rateAt: number
  currency: DisplayCurrency
  /** Demo switch: the next transaction (or invoice read) fails. */
  failNext: boolean
}

type WalletActions = {
  setCurrency: (currency: DisplayCurrency) => void
  toggleCurrency: () => void
  setFailNext: (failNext: boolean) => void
  /** Returns the demo fail flag and clears it. */
  consumeFailNext: () => boolean
  addTransaction: (tx: Transaction) => void
  updateTransaction: (id: string, patch: Partial<Transaction>) => void
  adjustBalance: (asset: AssetSymbol, delta: number) => void
  addRecipient: (recipient: Recipient) => void
  removeRecipient: (
    id: string,
  ) => { recipient: Recipient; index: number } | null
  restoreRecipient: (recipient: Recipient, index: number) => void
  driftRate: () => void
  emptyWallet: () => void
  reset: () => void
}

export type WalletState = WalletData & WalletActions

const initialData = (): WalletData => {
  const recipients = seedRecipients()
  return {
    balances: seedBalances(),
    txs: seedTransactions(recipients, SAMPLE_RATE),
    recipients,
    rate: SAMPLE_RATE,
    rateAt: Date.now(),
    currency: 'USD',
    failNext: false,
  }
}

export const useWalletStore = create<WalletState>()((set, get) => ({
  ...initialData(),

  setCurrency: (currency) => set({ currency }),
  toggleCurrency: () =>
    set((s) => ({ currency: s.currency === 'USD' ? 'NGN' : 'USD' })),

  setFailNext: (failNext) => set({ failNext }),
  consumeFailNext: () => {
    const { failNext } = get()
    if (failNext) set({ failNext: false })
    return failNext
  },

  addTransaction: (tx) => set((s) => ({ txs: [tx, ...s.txs] })),
  updateTransaction: (id, patch) =>
    set((s) => ({
      txs: s.txs.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    })),

  adjustBalance: (asset, delta) =>
    set((s) => ({
      balances: { ...s.balances, [asset]: s.balances[asset] + delta },
    })),

  addRecipient: (recipient) =>
    set((s) => ({ recipients: [...s.recipients, recipient] })),
  removeRecipient: (id) => {
    const index = get().recipients.findIndex((r) => r.id === id)
    if (index < 0) return null
    const recipient = get().recipients[index]
    set((s) => ({ recipients: s.recipients.filter((r) => r.id !== id) }))
    return { recipient, index }
  },
  restoreRecipient: (recipient, index) =>
    set((s) => ({
      recipients: [
        ...s.recipients.slice(0, index),
        recipient,
        ...s.recipients.slice(index),
      ],
    })),

  driftRate: () =>
    set((s) => ({
      rate: Math.max(1400, s.rate + (Math.random() - 0.5) * 1.2),
      rateAt: Date.now(),
    })),

  emptyWallet: () =>
    set({
      balances: { sUSD: 0, rUSD: 0, cWBTC: 0, CKB: 0 },
      txs: [],
    }),

  reset: () => set(initialData()),
}))
