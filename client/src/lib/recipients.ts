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
