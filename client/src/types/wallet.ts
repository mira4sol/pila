export type AssetSymbol = 'sUSD' | 'rUSD' | 'cWBTC' | 'CKB'

export type AssetInfo = {
  readonly full: string
  readonly price: number
  readonly decimals: number
  readonly change: number
}

export type DisplayCurrency = 'USD' | 'NGN'

export type Country = 'NG' | 'US'

export type TransferMethod = 'ACH' | 'Wire'

type RecipientBase = {
  readonly id: string
  readonly name: string
  readonly bank: string
  readonly acct: string
}

export type NgRecipient = RecipientBase & { readonly country: 'NG' }

export type UsRecipient = RecipientBase & {
  readonly country: 'US'
  readonly routing: string
  readonly method: TransferMethod
}

export type Recipient = NgRecipient | UsRecipient

/** dep: Fiber invoice deposit · dl1: on-chain deposit · rcv: received from user
 *  user: sent to user · inv: paid invoice · l1: sent on chain · bank: bank payout */
export type TxKind = 'dep' | 'dl1' | 'rcv' | 'user' | 'inv' | 'l1' | 'bank'

export type TxStatus = 'success' | 'pending' | 'open' | 'failed' | 'expired'

export type BankPayout = {
  readonly recipientId: string
  readonly name: string
  readonly bank: string
  readonly last4: string
  readonly country: Country
  readonly method: string
  readonly rate: number
  readonly receive: number
}

export type Transaction = {
  readonly id: string
  readonly ref: string
  readonly kind: TxKind
  readonly asset: AssetSymbol
  /** null for an invoice with no amount set */
  readonly amount: number | null
  readonly fee: number
  readonly ts: number
  readonly status: TxStatus
  readonly elapsed: number
  readonly total: number
  readonly checkedAt: number
  readonly willFail: boolean
  readonly party: string
  readonly stages: readonly string[]
  readonly stage: number
  readonly expiresAt?: number
  readonly sessionId?: string
  readonly payout?: BankPayout
}

export type InvoiceMeta = {
  readonly asset: AssetSymbol
  readonly amount: number | null
  readonly description: string
  readonly payee: string
  readonly expiresAt: number
  readonly own?: boolean
}

export type User = {
  readonly name: string
  readonly email: string
}
