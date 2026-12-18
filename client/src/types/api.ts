/* Shapes of the Pila API (backend/src/modules/*), as sent over the wire. */

export const API_ERROR_CODES = [
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'KYC_REQUIRED',
  'NOT_FOUND',
  'CONFLICT',
  'INSUFFICIENT_FUNDS',
  'IDEMPOTENCY_KEY_REQUIRED',
  'IDEMPOTENCY_KEY_REUSED',
  'IDEMPOTENCY_IN_PROGRESS',
  'INVALID_DESTINATION',
  'LIQUIDITY_UNAVAILABLE',
  'RATE_LIMITED',
  'UPSTREAM_ERROR',
  'SERVICE_UNAVAILABLE',
  'INTERNAL_ERROR',
] as const
export type ApiErrorCode = (typeof API_ERROR_CODES)[number]

/** zod's flattenError, used for VALIDATION_ERROR details. */
export type ValidationDetails = {
  readonly formErrors: readonly string[]
  readonly fieldErrors: Readonly<Record<string, readonly string[] | undefined>>
}

export type ApiAssetSymbol = 'CKB' | 'RUSD' | 'SUSD' | 'cWBTC'

/** Display-unit decimal string, e.g. "12.5". */
export type DecimalString = string
/** ISO-8601 timestamp. */
export type IsoDate = string

/* ---------- auth & profile ---------- */

export type KycStatus = 'unverified' | 'pending' | 'verified' | 'failed'
export type UserRole = 'user' | 'admin'

export type UserProfile = {
  readonly id: string
  readonly email: string
  readonly role: UserRole
  readonly country: string | null
  readonly defaultCurrency: string | null
  readonly kycStatus: KycStatus
  readonly status: 'active' | 'suspended'
}

export type UpdateProfileInput = {
  readonly country: 'NG' | 'GH' | 'KE' | 'ZA' | 'UG'
  readonly defaultCurrency?: 'NGN' | 'GHS' | 'KES' | 'ZAR' | 'UGX'
}

export type AuthSession = {
  readonly accessToken: string
  readonly tokenType: 'Bearer'
  readonly expiresIn: number
  readonly user: UserProfile
  readonly isNewUser: boolean
}

export type KycSession = {
  readonly widgetId: string
  readonly referenceId: string
}

export type KycStatusView = {
  readonly kycStatus: KycStatus
  readonly latestVerification: {
    readonly referenceId: string
    readonly status: string
    readonly createdAt: IsoDate
    readonly updatedAt: IsoDate
  } | null
}

/* ---------- assets, prices, wallet ---------- */

export type SupportedAsset = {
  readonly symbol: ApiAssetSymbol
  readonly name: string
  readonly kind: 'native' | 'udt'
  readonly decimals: number
}

export type PriceSource = 'fixed' | 'market'

export type Rates = {
  readonly usdNgn: DecimalString | null
  readonly usdNgnAsOf: IsoDate | null
  readonly pricesAsOf: IsoDate | null
  readonly pricesStale: boolean
  readonly assets: readonly {
    readonly asset: ApiAssetSymbol
    readonly usd: DecimalString | null
    readonly ngn: DecimalString | null
    readonly source: PriceSource
    /** Percent change over 24 hours; null when the price API has none. */
    readonly change24h: number | null
  }[]
}

export type WalletBalance = {
  readonly asset: ApiAssetSymbol
  readonly amount: DecimalString
  readonly baseUnits: string
}

export type WalletTotal = {
  readonly totalUsd: DecimalString
  readonly totalNgn: DecimalString | null
  readonly usdNgnRate: DecimalString | null
  readonly usdNgnRateAsOf: IsoDate | null
  /** False when some asset has no price, so the total leaves it out. */
  readonly complete: boolean
  readonly pricesAsOf: IsoDate | null
  readonly pricesStale: boolean
  readonly assets: readonly (WalletBalance & {
    readonly priceUsd: DecimalString | null
    readonly priceNgn: DecimalString | null
    readonly priceSource: PriceSource
    readonly valueUsd: DecimalString | null
    readonly valueNgn: DecimalString | null
  })[]
}

export type LedgerEntryType =
  | 'deposit'
  | 'faucet'
  | 'internal_transfer'
  | 'external_transfer_reserve'
  | 'external_transfer_settle'
  | 'external_transfer_reverse'
  | 'fee'
  | 'offramp_reserve'
  | 'offramp_settle'
  | 'offramp_reverse'

export type WalletTransaction = {
  readonly id: string
  readonly transactionId: string
  readonly type: LedgerEntryType
  readonly direction: 'in' | 'out'
  readonly description: string
  readonly asset: ApiAssetSymbol
  readonly amount: DecimalString
  readonly baseUnits: string
  readonly reference:
    | { readonly kind: 'deposit'; readonly paymentHash: string }
    | { readonly kind: 'faucet'; readonly claimId: string }
    | { readonly kind: 'transfer'; readonly transferId: string }
    | {
        readonly kind: 'external_transfer'
        readonly transferId: string
        readonly phase: string
      }
    | {
        readonly kind: 'offramp'
        readonly offrampId: string
        readonly phase: string
      }
    | { readonly kind: 'other'; readonly key: string }
  readonly createdAt: IsoDate
}

export type WalletTransactionsPage = {
  readonly transactions: readonly WalletTransaction[]
  readonly nextBefore: IsoDate | null
}

/** Cursor pagination shared by the list endpoints. */
export type PageParams = {
  readonly limit?: number
  readonly before?: IsoDate
}

/* ---------- deposits ---------- */

export type DepositStatus = 'open' | 'paid' | 'expired' | 'cancelled'

export type Deposit = {
  readonly id: string
  readonly asset: ApiAssetSymbol
  readonly amount: DecimalString
  readonly status: DepositStatus
  readonly invoice: string
  readonly paymentHash: string
  readonly shortId: string | null
  readonly expiresAt: IsoDate
  readonly paidAt: IsoDate | null
  readonly createdAt: IsoDate
}

export type CreatedDeposit = Deposit & {
  /** PNG data URL of the invoice QR code. */
  readonly qrData: string
}

export type CreateDepositInput = {
  readonly asset: ApiAssetSymbol
  readonly amount: DecimalString
}

/* ---------- L1 (CKB testnet) deposits ---------- */

export type L1DepositAddress = {
  readonly address: string
  readonly network: 'testnet'
  readonly requiredConfirmations: number
  readonly qrData: string
}

export type L1DepositStatus = 'pending' | 'credited'

export type L1Deposit = {
  readonly id: string
  readonly asset: ApiAssetSymbol
  readonly amount: DecimalString
  readonly status: L1DepositStatus
  readonly txHash: string
  readonly outputIndex: number
  readonly blockNumber: number
  readonly requiredConfirmations: number
  readonly creditedAt: IsoDate | null
  readonly createdAt: IsoDate
}

/* ---------- faucet (testnet) ---------- */

export type FaucetAssetSymbol = 'SUSD' | 'CKB'

export type FaucetAssetStatus = {
  readonly asset: FaucetAssetSymbol
  readonly name: string
  readonly amount: DecimalString
  readonly baseUnits: string
  readonly available: boolean
  readonly lastClaimedAt: IsoDate | null
  readonly nextAvailableAt: IsoDate | null
  readonly remainingSeconds: number
}

export type FaucetStatus = {
  readonly network: 'testnet'
  readonly cooldownSeconds: number
  readonly assets: readonly FaucetAssetStatus[]
}

export type FaucetClaim = {
  readonly id: string
  readonly asset: ApiAssetSymbol
  readonly amount: DecimalString
  readonly baseUnits: string
  readonly ledgerTransactionId: string
  readonly createdAt: IsoDate
}

export type FaucetClaimResponse = {
  readonly claim: FaucetClaim
  readonly nextAvailableAt: IsoDate
  readonly cooldownSeconds: number
  readonly balance: WalletBalance
}

/* ---------- transfers ---------- */

export type TransferStatus = 'pending' | 'succeeded' | 'failed'

export type Transfer = {
  readonly id: string
  /** internal: between Pila users · external: Fiber · onchain: CKB L1 transaction. */
  readonly kind: 'internal' | 'external' | 'onchain'
  readonly direction: 'sent' | 'received'
  readonly status: TransferStatus
  readonly asset: ApiAssetSymbol
  readonly amount: DecimalString
  readonly fee: DecimalString
  readonly feeReserve: DecimalString
  readonly senderUserId: string
  readonly recipientUserId: string | null
  /** Invoice, pubkey or CKB address paid; only shown to the sender. */
  readonly destination: string | null
  /** Onchain transfers: the L1 transaction hash. Absent on transfers cached before L1 existed. */
  readonly txHash?: string | null
  readonly counterpartyEmail: string | null
  readonly paymentHash: string | null
  readonly failureReason: string | null
  readonly createdAt: IsoDate
  readonly updatedAt: IsoDate
}

export type CreateTransferInput = {
  readonly asset: ApiAssetSymbol
  /** Required for an email or pubkey; an invoice carries its own amount. */
  readonly amount?: DecimalString
  /** A Pila user's email, a Fiber invoice or a Fiber node pubkey. */
  readonly to: string
}

export type CreateInternalTransferInput = {
  readonly asset: ApiAssetSymbol
  readonly amount: DecimalString
  readonly recipient: { readonly email: string } | { readonly userId: string }
}

export type CreateOnchainTransferInput = {
  readonly asset: ApiAssetSymbol
  readonly amount: DecimalString
  /** CKB testnet address (ckt1…). */
  readonly address: string
}

export type OnchainPreviewInput = {
  readonly asset: ApiAssetSymbol
  readonly amount?: DecimalString
  readonly address: string
}

export type OnchainPreview = {
  readonly asset: ApiAssetSymbol
  /** The address as the server normalised it. */
  readonly address: string
  /** Another Pila user's deposit address: settled inside Pila, no fee. */
  readonly internal: boolean
  readonly minAmount: DecimalString | null
  /** Network fee on top of the amount; null until an amount is given. */
  readonly fee: DecimalString | null
  readonly payable: boolean
  readonly problem: string | null
}

export type CreateExternalTransferInput = {
  readonly asset: ApiAssetSymbol
  readonly amount?: DecimalString
  readonly destination:
    { readonly invoice: string } | { readonly pubkey: string }
}

export type InvoicePreview = {
  /** null: a token Pila does not support. */
  readonly asset: ApiAssetSymbol | null
  readonly amount: DecimalString | null
  readonly maxFee: DecimalString | null
  readonly description: string | null
  readonly payeePubkey: string | null
  readonly paymentHash: string
  readonly network: 'Fibb' | 'Fibt' | 'Fibd'
  readonly expiresAt: IsoDate | null
  /** Another Pila user's invoice: settled inside Pila, no network fee. */
  readonly internal: boolean
  readonly own: boolean
  readonly payable: boolean
  readonly problem: string | null
}

/* ---------- recipients & banks ---------- */

export type RecipientCountry = 'NG' | 'US'

type BankDetailsBase = {
  readonly accountHolderName: string
  readonly bankName: string
  readonly accountNumber: string
}

export type UsAddress = {
  readonly line1: string
  readonly line2: string | null
  readonly city: string
  readonly state: string
  readonly postalCode: string
}

export type ApiRecipient = {
  readonly id: string
  readonly nickname: string
  readonly currency: string
  readonly createdAt: IsoDate
  readonly updatedAt: IsoDate
} & (
  | {
      readonly country: 'NG'
      readonly bankDetails: BankDetailsBase & { readonly bankCode: string }
    }
  | {
      readonly country: 'US'
      readonly bankDetails: BankDetailsBase & {
        readonly holderType: 'individual' | 'business'
        readonly email: string | null
        readonly ach: {
          readonly routingNumber: string
          readonly accountType: 'checking' | 'savings'
        } | null
        readonly wire: { readonly routingNumber: string } | null
        readonly address: UsAddress | null
      }
    }
)

export type CreateRecipientInput =
  | {
      readonly country: 'NG'
      readonly nickname: string
      readonly accountHolderName: string
      readonly bankName?: string
      readonly bankCode: string
      readonly accountNumber: string
    }
  | {
      readonly country: 'US'
      readonly nickname: string
      readonly accountHolderName: string
      readonly holderType?: 'individual' | 'business'
      readonly bankName: string
      readonly accountNumber: string
      readonly email?: string
      readonly ach?: {
        readonly routingNumber: string
        readonly accountType: 'checking' | 'savings'
      }
      readonly wire?: { readonly routingNumber: string }
      readonly address?: Omit<UsAddress, 'line2'> & { readonly line2?: string }
    }

export type NgBank = {
  readonly code: string
  readonly name: string
  readonly cbnCode: string | null
}

export type ResolvedNgAccount = {
  readonly accountName: string
  readonly accountNumber: string
  readonly bankCode: string
  readonly bankName: string
}

/* ---------- off-ramps (bank withdrawals) ---------- */

export type PayoutRail = 'nip' | 'ach' | 'wire'
export type OfframpStatus =
  'pending' | 'processing' | 'completed' | 'failed' | 'reversed'

type OfframpPricing = {
  readonly asset: ApiAssetSymbol
  readonly amount: DecimalString
  readonly rail: PayoutRail
  readonly fiat: {
    readonly currency: 'NGN' | 'USD'
    readonly amount: DecimalString
  }
  readonly usdValue: DecimalString
  readonly ngnValue: DecimalString | null
  readonly rates: {
    readonly assetUsd: DecimalString
    readonly usdNgn: DecimalString | null
  }
}

export type OfframpInput = {
  readonly asset: ApiAssetSymbol
  readonly recipientId: string
  readonly rail?: PayoutRail
} & (
  | { readonly amount: DecimalString; readonly usdAmount?: never }
  | { readonly usdAmount: DecimalString; readonly amount?: never }
)

export type OfframpQuote = OfframpPricing & {
  readonly minimumUsd: DecimalString
  readonly recipient: {
    readonly id: string
    readonly nickname: string
    readonly country: RecipientCountry
  }
}

export type Offramp = OfframpPricing & {
  readonly id: string
  readonly status: OfframpStatus
  readonly recipient: {
    readonly id: string | null
    readonly nickname: string
    readonly country: RecipientCountry
    readonly accountName: string
    readonly accountNumber: string
    readonly bankName: string
    readonly bankCode: string | null
    readonly routingNumber: string | null
  }
  readonly reference: string
  readonly providerStatus: string | null
  readonly failureReason: string | null
  readonly createdAt: IsoDate
  readonly updatedAt: IsoDate
  readonly completedAt: IsoDate | null
}

/* ---------- payment links ---------- */

export type PaymentLink = {
  readonly shortId: string
  readonly status: DepositStatus
  readonly asset: ApiAssetSymbol
  readonly assetName: string
  readonly amount: DecimalString
  readonly network: string
  readonly invoice: string | null
  readonly qrData: string | null
  readonly expiresAt: IsoDate
  readonly paidAt: IsoDate | null
}

/* ---------- nearby (Bluetooth / NFC offline-capable payments) ---------- */

export type EcPublicKeyJwk = {
  readonly kty: 'EC'
  readonly crv: 'P-256'
  readonly x: string
  readonly y: string
}

export type DeviceKey = {
  readonly id: string
  readonly label: string
  readonly fingerprint: string
  readonly lastUsedAt: IsoDate | null
  readonly createdAt: IsoDate
}

export type NearbySettleReceipt = {
  readonly v: 1
  readonly t: 'rcpt'
  readonly ok: true
  readonly txId: string
  readonly h: string
  readonly a: ApiAssetSymbol
  readonly m: DecimalString
  readonly paidAt: number
  readonly proof: string
}

export type NearbySettleResponse = {
  readonly transfer: Transfer
  readonly receipt: NearbySettleReceipt
}

/* ---------- admin ---------- */

export type AdminUpdatableKycStatus = 'unverified' | 'pending' | 'verified'
export type AdminUsersSort =
  'holdings_desc' | 'holdings_asc' | 'newest' | 'oldest' | 'email_asc'

export type AdminKycCounts = {
  readonly verified: number
  readonly pending: number
  readonly unverified: number
  readonly failed: number
}

export type AdminUserAsset = {
  readonly asset: ApiAssetSymbol
  readonly amount: DecimalString
  readonly baseUnits: string
  readonly priceUsd: DecimalString | null
  readonly priceNgn: DecimalString | null
  readonly priceSource: PriceSource
  readonly valueUsd: DecimalString | null
  readonly valueNgn: DecimalString | null
  readonly sharePercent: number
}

export type AdminUserSummary = {
  readonly id: string
  readonly email: string
  readonly role: UserRole
  readonly status: 'active' | 'suspended'
  readonly kycStatus: KycStatus
  readonly kycCompleted: boolean
  readonly country: string | null
  readonly defaultCurrency: string | null
  readonly createdAt: IsoDate
  readonly totalUsd: DecimalString
  readonly totalNgn: DecimalString | null
  readonly complete: boolean
  readonly nonZeroAssetsCount: number
  readonly assets: readonly AdminUserAsset[]
}

export type AdminPlatformAssetHolding = {
  readonly asset: ApiAssetSymbol
  readonly amount: DecimalString
  readonly baseUnits: string
  readonly holdersCount: number
  readonly priceUsd: DecimalString | null
  readonly priceNgn: DecimalString | null
  readonly priceSource: PriceSource
  readonly valueUsd: DecimalString | null
  readonly valueNgn: DecimalString | null
  readonly sharePercent: number
}

export type AdminTodayAssetVolume = {
  readonly asset: ApiAssetSymbol
  readonly totalAmount: DecimalString
  readonly totalBaseUnits: string
  readonly depositAmount: DecimalString
  readonly transferAmount: DecimalString
  readonly internalTransferAmount: DecimalString
  readonly externalTransferAmount: DecimalString
  readonly offrampAmount: DecimalString
  readonly txCount: number
  readonly depositCount: number
  readonly transferCount: number
  readonly offrampCount: number
  readonly valueUsd: DecimalString | null
  readonly valueNgn: DecimalString | null
  readonly sharePercent: number
}

export type AdminOverview = {
  readonly users: {
    readonly total: number
    readonly active: number
    readonly suspended: number
    readonly admins: number
    readonly newLast7Days: number
    readonly newLast30Days: number
    readonly kyc: AdminKycCounts
  }
  readonly holdings: {
    readonly totalUsd: DecimalString
    readonly totalNgn: DecimalString | null
    readonly usdNgnRate: DecimalString | null
    readonly usdNgnRateAsOf: IsoDate | null
    readonly complete: boolean
    readonly pricesAsOf: IsoDate | null
    readonly pricesStale: boolean
    readonly assets: readonly AdminPlatformAssetHolding[]
  }
  readonly today: {
    readonly since: IsoDate
    readonly totalMovedUsd: DecimalString
    readonly totalMovedNgn: DecimalString | null
    readonly complete: boolean
    readonly totalTxCount: number
    readonly depositCount: number
    readonly transferCount: number
    readonly offrampCount: number
    readonly byAsset: readonly AdminTodayAssetVolume[]
  }
  readonly activity: {
    readonly deposits: {
      readonly total: number
      readonly paid: number
      readonly open: number
    }
    readonly transfers: {
      readonly total: number
      readonly succeeded: number
      readonly pending: number
      readonly failed: number
    }
    readonly offramps: {
      readonly total: number
      readonly completed: number
      readonly pending: number
      readonly processing: number
      readonly failed: number
    }
  }
  readonly recentUsers: readonly AdminUserSummary[]
}

export type AdminUsersQuery = {
  readonly q?: string
  readonly kyc?: 'all' | KycStatus
  readonly role?: 'all' | UserRole
  readonly sort?: AdminUsersSort
  readonly limit?: number
  readonly offset?: number
}

export type AdminUsersResponse = {
  readonly summary: {
    readonly totalUsers: number
    readonly filteredUsers: number
    readonly verifiedCount: number
    readonly kycCounts: AdminKycCounts
    readonly totalHoldingsUsd: DecimalString
    readonly totalHoldingsNgn: DecimalString | null
    readonly usdNgnRate: DecimalString | null
    readonly pricesAsOf: IsoDate | null
    readonly pricesStale: boolean
  }
  readonly total: number
  readonly limit: number
  readonly offset: number
  readonly users: readonly AdminUserSummary[]
}

export type AdminUserTransaction = {
  readonly id: string
  readonly kind:
    'deposit' | 'internal_transfer' | 'external_transfer' | 'offramp'
  readonly direction: 'in' | 'out'
  readonly status: string
  readonly asset: ApiAssetSymbol
  readonly amount: DecimalString
  readonly valueUsd: DecimalString | null
  readonly valueNgn: DecimalString | null
  readonly counterparty: string | null
  readonly reference: string | null
  readonly createdAt: IsoDate
}

export type AdminUserDetail = {
  readonly user: {
    readonly id: string
    readonly email: string
    readonly role: UserRole
    readonly status: 'active' | 'suspended'
    readonly kycStatus: KycStatus
    readonly kycCompleted: boolean
    readonly country: string | null
    readonly defaultCurrency: string | null
    readonly createdAt: IsoDate
    readonly updatedAt: IsoDate
  }
  readonly kyc: {
    readonly status: KycStatus
    readonly latestVerification: {
      readonly referenceId: string
      readonly status: string
      readonly resultSummary: Readonly<Record<string, unknown>> | null
      readonly createdAt: IsoDate
      readonly updatedAt: IsoDate
    } | null
  }
  readonly portfolio: {
    readonly totalUsd: DecimalString
    readonly totalNgn: DecimalString | null
    readonly usdNgnRate: DecimalString | null
    readonly usdNgnRateAsOf: IsoDate | null
    readonly complete: boolean
    readonly pricesAsOf: IsoDate | null
    readonly pricesStale: boolean
    readonly assets: readonly AdminUserAsset[]
  }
  readonly activity: {
    readonly paidDepositsCount: number
    readonly transfersCount: number
    readonly completedOfframpsCount: number
  }
  readonly recentTransactions: readonly AdminUserTransaction[]
}

export type AdminUserMutationResponse = {
  readonly id: string
  readonly email: string
  readonly role: UserRole
  readonly status: 'active' | 'suspended'
  readonly kycStatus: KycStatus
  readonly kycCompleted: boolean
  readonly updatedAt: IsoDate
}
