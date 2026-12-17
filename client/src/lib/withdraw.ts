import { ASSETS } from '#/lib/assets'
import { PATTERNS } from '#/lib/constants'
import { shorten } from '#/lib/format'
import type {
  NearbyPaymentRequest,
  NearbyTransportMethod,
} from '#/lib/nearby/protocol'
import type { IconName } from '#/types/icon'
import type { AssetSymbol, Recipient } from '#/types/wallet'

/** Display-only bank cash-out fee rate (0.9%). */
export const BANK_WITHDRAW_FEE_RATE = 0.009
export const BANK_WITHDRAW_FEE_LABEL = '0.9%'

/** Bank cash-out fee in the sending asset, rounded up to its decimal precision. */
export const bankWithdrawFee = (amount: number, asset: AssetSymbol): number => {
  if (!(amount > 0)) return 0
  const m = 10 ** ASSETS[asset].decimals
  return Math.ceil(amount * BANK_WITHDRAW_FEE_RATE * m - 1e-9) / m
}

export type WithdrawDestination = 'user' | 'inv' | 'nearby' | 'l1' | 'bank'

export type WithdrawOption = {
  readonly id: WithdrawDestination
  readonly icon: IconName
  readonly title: string
  readonly description: string
  readonly comingSoon?: boolean
}

export const WITHDRAW_OPTIONS: readonly WithdrawOption[] = [
  {
    id: 'user',
    icon: 'mail',
    title: 'Send to Pila user',
    description:
      'Send to anyone on Pila using their email. Arrives instantly, no fee.',
  },
  {
    id: 'inv',
    icon: 'bolt',
    title: 'Pay a Fiber invoice',
    description:
      'Paste a Fiber invoice and pay it over the network in seconds.',
  },
  {
    id: 'nearby',
    icon: 'nearby',
    title: 'Pay nearby',
    description:
      'Pay someone next to you over Bluetooth or NFC. Works even when you are offline.',
  },
  {
    id: 'l1',
    icon: 'cube',
    title: 'Send to public address',
    description:
      'Move funds to a CKB Layer 1 address. Confirms in about a minute.',
    comingSoon: true,
  },
  {
    id: 'bank',
    icon: 'bank',
    title: 'Withdraw to bank',
    description:
      'Cash out to a Nigerian bank account, or a US account by ACH or wire.',
  },
]

/** Field-level message shown when a destination is not valid. */
export const DESTINATION_ERRORS = {
  user: 'Enter a valid email address, like name@example.com.',
  inv: 'This does not look like a Fiber invoice. Invoices start with fibb1.',
  l1: 'Enter a CKB address that starts with ckb1.',
} as const

export const isValidAddress = (value: string): boolean =>
  PATTERNS.address.test(value.trim())

export const looksLikeInvoice = (value: string): boolean =>
  PATTERNS.invoice.test(value.trim())

export const withdrawEta = (
  dest: WithdrawDestination | null,
  recipient: Recipient | undefined,
): string => {
  if (dest === 'bank' && recipient) {
    if (recipient.country === 'NG') return 'Within minutes'
    return recipient.method === 'Wire'
      ? 'Same business day'
      : '1 to 3 business days'
  }
  return dest === 'l1' ? 'About a minute' : 'Instantly'
}

export const recipientAccountLine = (r: Recipient): string =>
  r.country === 'NG'
    ? `${r.bank} ••${r.acct.slice(-4)}`
    : `${r.bank} · ${r.method} ••${r.acct.slice(-4)}`

export type DestinationInfo = {
  readonly icon: IconName
  readonly label: string
  readonly value: string
}

type DestinationFields = {
  readonly dest: WithdrawDestination | null
  readonly email: string
  readonly invoice: string
  readonly address: string
  readonly nearbyMethod?: NearbyTransportMethod | null
  readonly nearbyRequest?: NearbyPaymentRequest | null
}

export const destinationInfo = (
  {
    dest,
    email,
    invoice,
    address,
    nearbyMethod,
    nearbyRequest,
  }: DestinationFields,
  recipient: Recipient | undefined,
): DestinationInfo => {
  if (dest === 'user')
    return { icon: 'mail', label: 'Pila user', value: email.trim() }
  if (dest === 'inv')
    return {
      icon: 'bolt',
      label: 'Fiber invoice',
      value: shorten(invoice.trim(), 12, 6),
    }
  if (dest === 'nearby')
    return {
      icon: nearbyMethod === 'nfc' ? 'nfc' : 'bluetooth',
      label: nearbyMethod === 'nfc' ? 'Nearby (NFC)' : 'Nearby (Bluetooth)',
      value: nearbyRequest?.r ?? '',
    }
  if (dest === 'l1')
    return {
      icon: 'cube',
      label: 'CKB address',
      value: shorten(address.trim(), 12, 8),
    }
  if (!recipient) return { icon: 'bank', label: '', value: '' }
  return {
    icon: 'bank',
    label: recipient.name,
    value:
      recipient.country === 'NG'
        ? `${recipientAccountLine(recipient)} · NGN`
        : recipientAccountLine(recipient),
  }
}
