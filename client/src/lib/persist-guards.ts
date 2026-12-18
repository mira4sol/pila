import { isApiAssetSymbol } from '#/lib/api-assets'
import {
  isArrayOf,
  isBoolean,
  isFiniteNumber,
  isNullableNumber,
  isNullableString,
  isOneOf,
  isRecord,
  isString,
} from '#/lib/persist'
import type {
  Deposit,
  DepositStatus,
  FaucetClaim,
  L1Deposit,
  L1DepositStatus,
  KycStatus,
  Offramp,
  OfframpStatus,
  PayoutRail,
  PriceSource,
  Rates,
  RecipientCountry,
  Transfer,
  TransferStatus,
  UserProfile,
  UserRole,
  WalletTotal,
} from '#/types/api'
import type { DisplayCurrency } from '#/types/wallet'

const DISPLAY_CURRENCIES = [
  'USD',
  'NGN',
] as const satisfies readonly DisplayCurrency[]
const PRICE_SOURCES = [
  'fixed',
  'market',
] as const satisfies readonly PriceSource[]
const KYC_STATUSES = [
  'unverified',
  'pending',
  'verified',
  'failed',
] as const satisfies readonly KycStatus[]
const USER_STATUSES = ['active', 'suspended'] as const
const USER_ROLES = ['user', 'admin'] as const satisfies readonly UserRole[]
const DEPOSIT_STATUSES = [
  'open',
  'paid',
  'expired',
  'cancelled',
] as const satisfies readonly DepositStatus[]
const L1_DEPOSIT_STATUSES = [
  'pending',
  'credited',
] as const satisfies readonly L1DepositStatus[]
const TRANSFER_KINDS = ['internal', 'external', 'onchain'] as const
const TRANSFER_DIRECTIONS = ['sent', 'received'] as const
const TRANSFER_STATUSES = [
  'pending',
  'succeeded',
  'failed',
] as const satisfies readonly TransferStatus[]
const OFFRAMP_STATUSES = [
  'pending',
  'processing',
  'completed',
  'failed',
  'reversed',
] as const satisfies readonly OfframpStatus[]
const PAYOUT_RAILS = [
  'nip',
  'ach',
  'wire',
] as const satisfies readonly PayoutRail[]
const RECIPIENT_COUNTRIES = [
  'NG',
  'US',
] as const satisfies readonly RecipientCountry[]
const FIAT_CURRENCIES = ['NGN', 'USD'] as const

export const isDisplayCurrency = (value: unknown): value is DisplayCurrency =>
  isOneOf(value, DISPLAY_CURRENCIES)

const isWalletTotalAsset = (
  value: unknown,
): value is WalletTotal['assets'][number] =>
  isRecord(value) &&
  isApiAssetSymbol(value.asset) &&
  isString(value.amount) &&
  isString(value.baseUnits) &&
  isNullableString(value.priceUsd) &&
  isNullableString(value.priceNgn) &&
  isOneOf(value.priceSource, PRICE_SOURCES) &&
  isNullableString(value.valueUsd) &&
  isNullableString(value.valueNgn)

export const isWalletTotal = (value: unknown): value is WalletTotal =>
  isRecord(value) &&
  isString(value.totalUsd) &&
  isNullableString(value.totalNgn) &&
  isNullableString(value.usdNgnRate) &&
  isNullableString(value.usdNgnRateAsOf) &&
  isBoolean(value.complete) &&
  isNullableString(value.pricesAsOf) &&
  isBoolean(value.pricesStale) &&
  isArrayOf(value.assets, isWalletTotalAsset)

const isRateAsset = (value: unknown): value is Rates['assets'][number] =>
  isRecord(value) &&
  isApiAssetSymbol(value.asset) &&
  isNullableString(value.usd) &&
  isNullableString(value.ngn) &&
  isOneOf(value.source, PRICE_SOURCES) &&
  isNullableNumber(value.change24h)

export const isRates = (value: unknown): value is Rates =>
  isRecord(value) &&
  isNullableString(value.usdNgn) &&
  isNullableString(value.usdNgnAsOf) &&
  isNullableString(value.pricesAsOf) &&
  isBoolean(value.pricesStale) &&
  isArrayOf(value.assets, isRateAsset)

export const isUserProfile = (value: unknown): value is UserProfile =>
  isRecord(value) &&
  isString(value.id) &&
  isString(value.email) &&
  isOneOf(value.role, USER_ROLES) &&
  isNullableString(value.country) &&
  isNullableString(value.defaultCurrency) &&
  isOneOf(value.kycStatus, KYC_STATUSES) &&
  isOneOf(value.status, USER_STATUSES)

export const isDeposit = (value: unknown): value is Deposit =>
  isRecord(value) &&
  isString(value.id) &&
  isApiAssetSymbol(value.asset) &&
  isString(value.amount) &&
  isOneOf(value.status, DEPOSIT_STATUSES) &&
  isString(value.invoice) &&
  isString(value.paymentHash) &&
  isNullableString(value.shortId) &&
  isString(value.expiresAt) &&
  isNullableString(value.paidAt) &&
  isString(value.createdAt)

export const isL1Deposit = (value: unknown): value is L1Deposit =>
  isRecord(value) &&
  isString(value.id) &&
  isApiAssetSymbol(value.asset) &&
  isString(value.amount) &&
  isOneOf(value.status, L1_DEPOSIT_STATUSES) &&
  isString(value.txHash) &&
  isFiniteNumber(value.outputIndex) &&
  isFiniteNumber(value.blockNumber) &&
  isFiniteNumber(value.requiredConfirmations) &&
  isNullableString(value.creditedAt) &&
  isString(value.createdAt)

export const isFaucetClaim = (value: unknown): value is FaucetClaim =>
  isRecord(value) &&
  isString(value.id) &&
  isApiAssetSymbol(value.asset) &&
  isString(value.amount) &&
  isString(value.baseUnits) &&
  isString(value.ledgerTransactionId) &&
  isString(value.createdAt)

export const isTransfer = (value: unknown): value is Transfer =>
  isRecord(value) &&
  isString(value.id) &&
  isOneOf(value.kind, TRANSFER_KINDS) &&
  isOneOf(value.direction, TRANSFER_DIRECTIONS) &&
  isOneOf(value.status, TRANSFER_STATUSES) &&
  isApiAssetSymbol(value.asset) &&
  isString(value.amount) &&
  isString(value.fee) &&
  isString(value.feeReserve) &&
  isString(value.senderUserId) &&
  isNullableString(value.recipientUserId) &&
  isNullableString(value.destination) &&
  (value.txHash === undefined || isNullableString(value.txHash)) &&
  isNullableString(value.counterpartyEmail) &&
  isNullableString(value.paymentHash) &&
  isNullableString(value.failureReason) &&
  isString(value.createdAt) &&
  isString(value.updatedAt)

const isOfframpRecipient = (value: unknown): value is Offramp['recipient'] =>
  isRecord(value) &&
  isNullableString(value.id) &&
  isString(value.nickname) &&
  isOneOf(value.country, RECIPIENT_COUNTRIES) &&
  isString(value.accountName) &&
  isString(value.accountNumber) &&
  isString(value.bankName) &&
  isNullableString(value.bankCode) &&
  isNullableString(value.routingNumber)

const isOfframpFiat = (value: unknown): value is Offramp['fiat'] =>
  isRecord(value) &&
  isOneOf(value.currency, FIAT_CURRENCIES) &&
  isString(value.amount)

const isOfframpRates = (value: unknown): value is Offramp['rates'] =>
  isRecord(value) && isString(value.assetUsd) && isNullableString(value.usdNgn)

export const isOfframp = (value: unknown): value is Offramp =>
  isRecord(value) &&
  isString(value.id) &&
  isOneOf(value.status, OFFRAMP_STATUSES) &&
  isApiAssetSymbol(value.asset) &&
  isString(value.amount) &&
  isOneOf(value.rail, PAYOUT_RAILS) &&
  isOfframpFiat(value.fiat) &&
  isString(value.usdValue) &&
  isNullableString(value.ngnValue) &&
  isOfframpRates(value.rates) &&
  isOfframpRecipient(value.recipient) &&
  isString(value.reference) &&
  isNullableString(value.providerStatus) &&
  isNullableString(value.failureReason) &&
  isString(value.createdAt) &&
  isString(value.updatedAt) &&
  isNullableString(value.completedAt)
