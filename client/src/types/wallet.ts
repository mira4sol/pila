export type AssetSymbol = 'sUSD' | 'rUSD' | 'cWBTC' | 'CKB'

export type AssetInfo = {
  readonly full: string
  /** Decimal places shown and accepted when typing amounts. */
  readonly decimals: number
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

/** dep: Fiber invoice deposit · dl1: on-chain deposit · fct: testnet faucet claim · rcv: received from user
 *  user: sent to user · inv: paid invoice · l1: sent on chain · bank: bank payout */
export type TxKind = 'dep' | 'dl1' | 'fct' | 'rcv' | 'user' | 'inv' | 'l1' | 'bank'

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
  /** When the server last confirmed this status. */
  readonly checkedAt: number
  readonly party: string
  readonly stages: readonly string[]
  readonly stage: number
  readonly expiresAt?: number
  /** Payment link id of a deposit invoice. */
  readonly sessionId?: string
  readonly payout?: BankPayout
}

export type InvoiceMeta = {
  readonly asset: AssetSymbol
  readonly amount: number | null
  /** The invoice amount exactly as the API wrote it. */
  readonly amountText: string | null
  /** Most the network fee can be; 0 for another Pila user's invoice. */
  readonly fee: number
  readonly description: string
  readonly payee: string
  readonly expiresAt: number | null
  readonly own: boolean
}

export type User = {
  readonly name: string
  readonly email: string
}
