import { create } from 'zustand'
import { assetAmount } from '#/lib/assets'
import { decodeInvoice } from '#/lib/invoice'
import { looksLikeInvoice } from '#/lib/withdraw'
import type { WithdrawDestination } from '#/lib/withdraw'
import { useWalletStore } from '#/stores/wallet-store'
import type {
  AssetSymbol,
  Country,
  InvoiceMeta,
  Recipient,
} from '#/types/wallet'

export type ParsedInvoice =
  | { readonly status: 'loading'; readonly invoice: string }
  | { readonly status: 'fail'; readonly invoice: string }
  | {
      readonly status: 'ok'
      readonly invoice: string
      readonly meta: InvoiceMeta
      readonly error: string
    }

export type DestinationField = 'email' | 'invoice' | 'address'

export type WithdrawFlow = {
  readonly dest: WithdrawDestination | null
  readonly email: string
  readonly invoice: string
  readonly address: string
  readonly country: Country
  readonly recipientId: string | null
  readonly recipientQuery: string
  readonly asset: AssetSymbol
  readonly amount: string
  readonly parsed: ParsedInvoice | null
  /** The invoice sets the token. */
  readonly locked: boolean
  /** The invoice sets the amount too. */
  readonly fixed: boolean
  readonly errors: Partial<Record<DestinationField, string>>
}

export type DepositMethod = 'inv' | 'l1'

export type DepositFlow = {
  readonly method: DepositMethod
  readonly asset: AssetSymbol
  readonly amount: string
  readonly checkedAt: number
  readonly busy: boolean
  readonly createFailed: boolean
  readonly invoice: string
  readonly sessionId: string
  readonly expiresAt: number
  /** The open invoice transaction recorded for this deposit, if any. */
  readonly txId: string | null
}

const newWithdraw = (): WithdrawFlow => ({
  dest: null,
  email: '',
  invoice: '',
  address: '',
  country: 'NG',
  recipientId: null,
  recipientQuery: '',
  asset: 'sUSD',
  amount: '',
  parsed: null,
  locked: false,
  fixed: false,
  errors: {},
})

const newDeposit = (asset: AssetSymbol = 'sUSD'): DepositFlow => ({
  method: 'inv',
  asset,
  amount: '',
  checkedAt: Date.now(),
  busy: false,
  createFailed: false,
  invoice: '',
  sessionId: '',
  expiresAt: 0,
  txId: null,
})

type FlowState = {
  withdraw: WithdrawFlow
  deposit: DepositFlow
  resetWithdraw: () => void
  patchWithdraw: (patch: Partial<WithdrawFlow>) => void
  setFieldError: (field: DestinationField, message: string) => void
  /** Typing in the email or address field: store it and clear its error. */
  editDestination: (field: 'email' | 'address', value: string) => void
  /** Typing in the invoice field: debounce a read of the invoice. */
  setInvoiceInput: (value: string) => void
  /** Read (decode) the current invoice; `fast` mirrors a paste or scan. */
  parseInvoice: (fast: boolean) => void
  /** Fresh deposit flow; keeps the last asset unless one is given. */
  resetDeposit: (asset?: AssetSymbol) => void
  patchDeposit: (patch: Partial<DepositFlow>) => void
}

let parseTimer: ReturnType<typeof setTimeout> | undefined

const readInvoice = (invoice: string): ParsedInvoice => {
  const wallet = useWalletStore.getState()
  if (wallet.consumeFailNext()) return { status: 'fail', invoice }
  const meta = decodeInvoice(invoice, wallet.txs)
  const balance = wallet.balances[meta.asset]
  let error = ''
  if (meta.own)
    error =
      'This is one of your own invoices. Share it with the person paying you instead.'
  else if (meta.expiresAt <= Date.now())
    error = 'This invoice has expired. Ask for a new one.'
  else if (meta.amount != null && meta.amount > balance + 1e-12)
    error = `This invoice asks for ${assetAmount(meta.amount, meta.asset)}, but you have ${assetAmount(balance, meta.asset)}.`
  return { status: 'ok', invoice, meta, error }
}

export const useFlowStore = create<FlowState>()((set, get) => ({
  withdraw: newWithdraw(),
  deposit: newDeposit(),

  resetWithdraw: () => set({ withdraw: newWithdraw() }),
  patchWithdraw: (patch) =>
    set((s) => ({ withdraw: { ...s.withdraw, ...patch } })),
  setFieldError: (field, message) =>
    set((s) => ({
      withdraw: {
        ...s.withdraw,
        errors: { ...s.withdraw.errors, [field]: message },
      },
    })),

  editDestination: (field, value) =>
    set((s) => ({
      withdraw: {
        ...s.withdraw,
        [field]: value,
        errors: { ...s.withdraw.errors, [field]: '' },
      },
    })),

  setInvoiceInput: (value) => {
    const { parsed, errors } = get().withdraw
    set((s) => ({
      withdraw: {
        ...s.withdraw,
        invoice: value,
        errors: { ...errors, invoice: '' },
        parsed: parsed && parsed.invoice !== value.trim() ? null : parsed,
      },
    }))
    clearTimeout(parseTimer)
    parseTimer = setTimeout(() => get().parseInvoice(false), 500)
  },

  parseInvoice: (fast) => {
    clearTimeout(parseTimer)
    const invoice = get().withdraw.invoice.trim()
    const { parsed } = get().withdraw
    if (!looksLikeInvoice(invoice)) {
      get().patchWithdraw({ parsed: null })
      return
    }
    if (parsed && parsed.invoice === invoice && parsed.status !== 'fail') return
    get().patchWithdraw({ parsed: { status: 'loading', invoice } })
    parseTimer = setTimeout(
      () => {
        const current = get().withdraw.parsed
        if (!current || current.invoice !== invoice) return
        get().patchWithdraw({ parsed: readInvoice(invoice) })
      },
      fast ? 900 : 1200,
    )
  },

  resetDeposit: (asset) =>
    set((s) => ({ deposit: newDeposit(asset ?? s.deposit.asset) })),
  patchDeposit: (patch) =>
    set((s) => ({ deposit: { ...s.deposit, ...patch } })),
}))

/** The chosen bank recipient, if it belongs to the selected country. */
export const selectRecipient = (
  withdraw: WithdrawFlow,
  recipients: readonly Recipient[],
): Recipient | undefined =>
  recipients.find(
    (r) => r.id === withdraw.recipientId && r.country === withdraw.country,
  )

export const isInvoiceReady = (withdraw: WithdrawFlow): boolean => {
  const p = withdraw.parsed
  return p?.status === 'ok' && p.invoice === withdraw.invoice.trim() && !p.error
}
