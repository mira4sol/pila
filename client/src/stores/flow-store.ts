import { create } from 'zustand'
import { fromApiAsset, toNumber } from '#/lib/api-assets'
import { assetAmount } from '#/lib/assets'
import { ApiError } from '#/lib/http-client'
import { previewInvoice } from '#/lib/http_requests/transfers.request'
import type {
  NearbyPaymentRequest,
  NearbyTransportMethod,
} from '#/lib/nearby/protocol'
import { clearActivePayerSession } from '#/lib/nearby/transport'
import { cachedOnchainFee } from '#/lib/queries'
import { readBalances } from '#/lib/wallet-data'
import { bankWithdrawFee, looksLikeInvoice } from '#/lib/withdraw'
import type { WithdrawDestination } from '#/lib/withdraw'
import type { InvoicePreview } from '#/types/api'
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
  /** The withdrawal request is on its way to the server. */
  readonly submitting: boolean
  /** The CKB address is being checked by the server before the amount step. */
  readonly checkingAddress: boolean
  /** The CKB address is another Pila user's deposit address: no fee, settles at once. */
  readonly l1Internal: boolean
  /** Selected Nearby Pay transport (Bluetooth or NFC). */
  readonly nearbyMethod: NearbyTransportMethod | null
  /** Payment request received over Bluetooth or NFC. */
  readonly nearbyRequest: NearbyPaymentRequest | null
  /** Human-readable name of the connected nearby receiver device. */
  readonly nearbyDeviceName: string
  /** Live status label while signing/transmitting/settling a nearby payment. */
  readonly nearbyStage: string
}

/** inv: Fiber invoice for a set amount · l1: the user's CKB testnet address, any amount. */
export type DepositMethod = 'inv' | 'l1'

export type DepositFlow = {
  readonly method: DepositMethod
  readonly asset: AssetSymbol
  readonly amount: string
  readonly busy: boolean
  /** Why the last attempt to create the invoice failed, or ''. */
  readonly createError: string
  readonly invoice: string
  readonly paymentHash: string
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
  submitting: false,
  checkingAddress: false,
  l1Internal: false,
  nearbyMethod: null,
  nearbyRequest: null,
  nearbyDeviceName: '',
  nearbyStage: '',
})

const newDeposit = (asset: AssetSymbol = 'sUSD'): DepositFlow => ({
  method: 'inv',
  asset,
  amount: '',
  busy: false,
  createError: '',
  invoice: '',
  paymentHash: '',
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
  /** Read (decode) the current invoice through the API. */
  parseInvoice: () => void
  /** Fresh deposit flow; keeps the last asset unless one is given. */
  resetDeposit: (asset?: AssetSymbol) => void
  patchDeposit: (patch: Partial<DepositFlow>) => void
}

let parseTimer: ReturnType<typeof setTimeout> | undefined
let parseRequest: AbortController | undefined

type InvoiceRead =
  | { readonly kind: 'parsed'; readonly parsed: ParsedInvoice }
  /** Not a payable Fiber invoice at all: shown on the field. */
  | { readonly kind: 'invalid'; readonly message: string }

const toMeta = (preview: InvoicePreview, asset: AssetSymbol): InvoiceMeta => ({
  asset,
  amount: toNumber(preview.amount),
  amountText: preview.amount,
  fee: toNumber(preview.maxFee) ?? 0,
  description: preview.description ?? '',
  payee: preview.payeePubkey ?? '',
  expiresAt: preview.expiresAt ? Date.parse(preview.expiresAt) : null,
  own: preview.own,
})

/** What stops this user paying, beyond the server's own checks: their balance. */
const balanceProblem = (meta: InvoiceMeta): string => {
  const balance = readBalances()?.[meta.asset]
  if (balance === undefined || meta.amount == null) return ''
  if (meta.amount > balance + 1e-12)
    return `This invoice asks for ${assetAmount(meta.amount, meta.asset)}, but you have ${assetAmount(balance, meta.asset)}.`
  if (meta.amount + meta.fee > balance + 1e-12)
    return `This invoice needs ${assetAmount(meta.amount, meta.asset)} plus up to ${assetAmount(meta.fee, meta.asset)} in network fees, but you have ${assetAmount(balance, meta.asset)}.`
  return ''
}

const readInvoice = async (
  invoice: string,
  signal: AbortSignal,
): Promise<InvoiceRead> => {
  try {
    const preview = await previewInvoice(invoice, signal)
    if (preview.asset === null)
      return {
        kind: 'invalid',
        message: preview.problem ?? 'Pila does not support this token.',
      }
    const meta = toMeta(preview, fromApiAsset(preview.asset))
    const error = preview.problem ?? balanceProblem(meta)
    return { kind: 'parsed', parsed: { status: 'ok', invoice, meta, error } }
  } catch (error) {
    // The server read it and said no (unparseable, wrong format): a field error.
    if (
      error instanceof ApiError &&
      error.status >= 400 &&
      error.status < 500 &&
      error.status !== 429
    )
      return { kind: 'invalid', message: error.message }
    return { kind: 'parsed', parsed: { status: 'fail', invoice } }
  }
}

export const useFlowStore = create<FlowState>()((set, get) => ({
  withdraw: newWithdraw(),
  deposit: newDeposit(),

  resetWithdraw: () => {
    clearTimeout(parseTimer)
    parseRequest?.abort()
    clearActivePayerSession()
    set({ withdraw: newWithdraw() })
  },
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
    parseTimer = setTimeout(() => get().parseInvoice(), 500)
  },

  parseInvoice: () => {
    clearTimeout(parseTimer)
    const invoice = get().withdraw.invoice.trim()
    const { parsed } = get().withdraw
    if (!looksLikeInvoice(invoice)) {
      parseRequest?.abort()
      get().patchWithdraw({ parsed: null })
      return
    }
    if (parsed && parsed.invoice === invoice && parsed.status !== 'fail') return
    parseRequest?.abort()
    const request = new AbortController()
    parseRequest = request
    get().patchWithdraw({ parsed: { status: 'loading', invoice } })
    void readInvoice(invoice, request.signal).then((result) => {
      const current = get().withdraw.parsed
      if (request.signal.aborted || current?.invoice !== invoice) return
      if (result.kind === 'parsed') {
        get().patchWithdraw({ parsed: result.parsed })
        return
      }
      get().patchWithdraw({ parsed: null })
      get().setFieldError('invoice', result.message)
    })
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

/**
 * Fee for this withdrawal in its asset: network fee for Fiber invoices and CKB addresses (as the
 * server last quoted it), 0.9% for bank payouts.
 */
export const withdrawFeeOf = (withdraw: WithdrawFlow): number => {
  if (withdraw.dest === 'inv' && withdraw.parsed?.status === 'ok')
    return withdraw.parsed.meta.fee
  if (withdraw.dest === 'bank')
    return bankWithdrawFee(parseFloat(withdraw.amount), withdraw.asset)
  if (withdraw.dest === 'l1' && !withdraw.l1Internal)
    return cachedOnchainFee(withdraw.asset, withdraw.address.trim())
  return 0
}
