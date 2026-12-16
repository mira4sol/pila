import type { Balances } from '#/lib/assets'
import { SAMPLE_CKB_ADDRESS } from '#/lib/constants'
import { DAY, HOUR, MINUTE } from '#/lib/format'
import {
  generateCkbAddress,
  generateInvoice,
  generateSessionId,
} from '#/lib/random'
import type { NewTransaction } from '#/lib/transactions'
import { createTransaction } from '#/lib/transactions'
import type { Recipient, Transaction, User } from '#/types/wallet'

export const SAMPLE_USER: User = {
  name: 'Tunde Bakare',
  email: 'tunde.bakare@gmail.com',
}

export const SAMPLE_RATE = 1488.45

export const seedBalances = (): Balances => ({
  sUSD: 0,
  rUSD: 0,
  cWBTC: 0,
  CKB: 0,
})

export const seedRecipients = (): Recipient[] => [
  {
    id: 'r1',
    country: 'NG',
    name: 'Tolu Adeyemi',
    bank: 'GTBank',
    acct: '0123454821',
  },
  {
    id: 'r2',
    country: 'NG',
    name: 'Chinedu Okafor',
    bank: 'Kuda',
    acct: '2049917730',
  },
  {
    id: 'r3',
    country: 'US',
    name: 'Jordan Lee',
    bank: 'Chase',
    routing: '110000000',
    acct: '000123456789',
    method: 'ACH',
  },
  {
    id: 'r4',
    country: 'NG',
    name: 'Amina Bello',
    bank: 'Access Bank',
    acct: '0712268304',
  },
  {
    id: 'r5',
    country: 'NG',
    name: 'Ifeoma Nwosu',
    bank: 'Zenith Bank',
    acct: '2210945517',
  },
  {
    id: 'r6',
    country: 'NG',
    name: 'Segun Balogun',
    bank: 'First Bank',
    acct: '3087711249',
  },
  {
    id: 'r7',
    country: 'NG',
    name: 'Kelechi Eze',
    bank: 'UBA',
    acct: '1023356671',
  },
  {
    id: 'r8',
    country: 'NG',
    name: 'Bisi Adebayo',
    bank: 'Moniepoint',
    acct: '6601938422',
  },
  {
    id: 'r9',
    country: 'US',
    name: 'Priya Shah',
    bank: 'Bank of America',
    routing: '026009593',
    acct: '004471889012',
    method: 'Wire',
  },
  {
    id: 'r10',
    country: 'US',
    name: 'Marcus Reed',
    bank: 'Wells Fargo',
    routing: '121000248',
    acct: '778201934',
    method: 'ACH',
  },
]

export const seedTransactions = (
  recipients: readonly Recipient[],
  rate: number,
): Transaction[] => {
  const n = Date.now()
  const samples: NewTransaction[] = [
    {
      kind: 'dep',
      asset: 'sUSD',
      amount: 120,
      status: 'open',
      ts: n - 12 * MINUTE,
      expiresAt: n + 48 * MINUTE,
      sessionId: generateSessionId(),
      party: generateInvoice('120'),
    },
    {
      kind: 'dep',
      asset: 'rUSD',
      amount: 75,
      status: 'expired',
      ts: n - DAY - 9 * HOUR,
      expiresAt: n - DAY - 8 * HOUR,
      sessionId: generateSessionId(),
      party: generateInvoice('75'),
    },
    {
      kind: 'bank',
      asset: 'sUSD',
      amount: 300,
      fee: 0.5,
      recipientId: 'r1',
      status: 'pending',
      elapsed: 24,
      total: 60,
      ts: n - 24e3,
    },
    {
      kind: 'dep',
      asset: 'CKB',
      amount: 12000,
      ts: n - 2 * HOUR,
      party: generateInvoice(''),
    },
    {
      kind: 'user',
      asset: 'rUSD',
      amount: 45,
      ts: n - 5 * HOUR,
      party: 'maya@example.com',
    },
    {
      kind: 'l1',
      asset: 'CKB',
      amount: 5000,
      fee: 1.02,
      ts: n - DAY - 3 * HOUR,
      party: SAMPLE_CKB_ADDRESS,
    },
    {
      kind: 'rcv',
      asset: 'sUSD',
      amount: 250,
      ts: n - DAY - 6 * HOUR,
      party: 'tunde@example.com',
    },
    {
      kind: 'bank',
      asset: 'rUSD',
      amount: 500,
      fee: 1,
      recipientId: 'r3',
      ts: n - 2 * DAY,
    },
    {
      kind: 'inv',
      asset: 'cWBTC',
      amount: 0.0012,
      ts: n - 3 * DAY,
      party: generateInvoice('0.0012'),
    },
    {
      kind: 'bank',
      asset: 'sUSD',
      amount: 150,
      fee: 0.5,
      recipientId: 'r2',
      status: 'failed',
      ts: n - 3 * DAY - 4 * HOUR,
    },
    {
      kind: 'dep',
      asset: 'cWBTC',
      amount: 0.005,
      ts: n - 4 * DAY,
      party: generateInvoice('0.005'),
    },
    {
      kind: 'dep',
      asset: 'rUSD',
      amount: 1000,
      ts: n - 5 * DAY,
      party: generateInvoice('1000'),
    },
    {
      kind: 'inv',
      asset: 'sUSD',
      amount: 12.5,
      ts: n - 6 * DAY,
      party: generateInvoice('12.5'),
    },
    {
      kind: 'dl1',
      asset: 'CKB',
      amount: 8000,
      ts: n - 3 * DAY - 2 * HOUR,
      party: generateCkbAddress(),
    },
    {
      kind: 'rcv',
      asset: 'CKB',
      amount: 3000,
      ts: n - 7 * DAY,
      party: 'kemi@example.com',
    },
  ]
  return samples
    .map((s) => createTransaction(s, { recipients, rate }))
    .sort((a, b) => b.ts - a.ts)
}
