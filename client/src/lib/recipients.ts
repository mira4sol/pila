import type { ApiRecipient, PayoutRail } from '#/types/api'
import type { Recipient } from '#/types/wallet'

export const toRecipient = (r: ApiRecipient): Recipient => {
  const base = {
    id: r.id,
    name: r.nickname,
    bank: r.bankDetails.bankName,
    acct: r.bankDetails.accountNumber,
  }
  if (r.country === 'NG') return { ...base, country: 'NG' }
  const { ach, wire } = r.bankDetails
  return {
    ...base,
    country: 'US',
    routing: ach?.routingNumber ?? wire?.routingNumber ?? '',
    method: ach ? 'ACH' : 'Wire',
  }
}

/** How a bank withdrawal to this recipient is paid out. */
export const railFor = (recipient: Recipient): PayoutRail => {
  if (recipient.country === 'NG') return 'nip'
  return recipient.method === 'ACH' ? 'ach' : 'wire'
}

/** The API caps nicknames at 50 characters; the holder's name is the default. */
export const nicknameFor = (name: string): string => name.trim().slice(0, 50)

/** USPS 2-letter state, district, territory and military codes accepted by the API. */
export const US_STATE_CODES = [
  'AL',
  'AK',
  'AZ',
  'AR',
  'CA',
  'CO',
  'CT',
  'DE',
  'FL',
  'GA',
  'HI',
  'ID',
  'IL',
  'IN',
  'IA',
  'KS',
  'KY',
  'LA',
  'ME',
  'MD',
  'MA',
  'MI',
  'MN',
  'MS',
  'MO',
  'MT',
  'NE',
  'NV',
  'NH',
  'NJ',
  'NM',
  'NY',
  'NC',
  'ND',
  'OH',
  'OK',
  'OR',
  'PA',
  'RI',
  'SC',
  'SD',
  'TN',
  'TX',
  'UT',
  'VT',
  'VA',
  'WA',
  'WV',
  'WI',
  'WY',
  'DC',
  'AS',
  'GU',
  'MP',
  'PR',
  'VI',
  'AA',
  'AE',
  'AP',
] as const

const US_STATE_SET = new Set<string>(US_STATE_CODES)

const HOLDER_NAME_RE = /^[\p{L}\p{M}0-9][\p{L}\p{M}0-9 .,'&()/-]*$/u
const US_ZIP_RE = /^\d{5}(-\d{4})?$/
const ABA_WEIGHTS = [3, 7, 1, 3, 7, 1, 3, 7, 1] as const

export const isValidHolderName = (value: string): boolean => {
  const trimmed = value.trim()
  return (
    trimmed.length >= 2 && trimmed.length <= 100 && HOLDER_NAME_RE.test(trimmed)
  )
}

export const isValidAbaRouting = (value: string): boolean => {
  if (!/^\d{9}$/.test(value)) return false
  const prefix = Number(value.slice(0, 2))
  const validPrefix =
    prefix <= 12 ||
    (prefix >= 21 && prefix <= 32) ||
    (prefix >= 61 && prefix <= 72) ||
    prefix === 80
  if (!validPrefix) return false
  const sum = ABA_WEIGHTS.reduce(
    (total, weight, i) => total + Number(value[i]) * weight,
    0,
  )
  return sum % 10 === 0
}

export const isValidUsState = (value: string): boolean =>
  US_STATE_SET.has(value.trim().toUpperCase())

export const isValidUsZip = (value: string): boolean =>
  US_ZIP_RE.test(value.trim())
