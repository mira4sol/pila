import { ASSETS, assetAmount } from '#/lib/assets'
import { dayLabel, shorten } from '#/lib/format'
import { generateTxRef } from '#/lib/random'
import type {
  AssetSymbol,
  BankPayout,
  Recipient,
  Transaction,
  TxKind,
  TxStatus,
} from '#/types/wallet'

const STAGES: Record<Exclude<TxKind, 'bank'>, readonly string[]> = {
  user: ['Submitted', 'Sending to Pila user', 'Delivered'],
  inv: ['Submitted', 'Routing over Fiber', 'Invoice paid'],
  l1: ['Submitted', 'Broadcast to CKB', 'Confirmed on chain'],
  dep: ['Payment detected', 'Confirming channel update', 'Credited to wallet'],
  rcv: ['Received'],
  dl1: ['Seen on CKB', 'Waiting for confirmations', 'Credited to wallet'],
}

const stagesOf = (kind: TxKind, payout?: BankPayout): readonly string[] => {
  if (kind !== 'bank') return STAGES[kind]
  if (payout?.country === 'NG')
    return [
      'Withdrawal submitted',
      'Converting to NGN',
      `Sent to ${payout.bank}`,
      'Paid to account',
    ]
  return [
    'Withdrawal submitted',
    'Converting to USD',
    `Sent by ${payout?.method ?? ''}`,
    'Arrived in account',
  ]
}

/** Which stage a transaction is at, given its status and elapsed time. */
export const stageFor = (
  status: TxStatus,
  elapsed: number,
  total: number,
  stageCount: number,
): number => {
  if (status === 'success') return stageCount - 1
  if (status === 'open' || status === 'expired') return 0
  if (status === 'failed') return Math.max(0, stageCount - 2)
  return Math.max(
    0,
    Math.min(stageCount - 2, Math.floor((elapsed / total) * (stageCount - 1))),
  )
}

export type NewTransaction = {
  readonly kind: TxKind
  readonly asset: AssetSymbol
  readonly amount: number | null
  readonly fee?: number
  readonly ts?: number
  readonly status?: TxStatus
  readonly elapsed?: number
  readonly total?: number
  readonly party?: string
  readonly expiresAt?: number
  readonly sessionId?: string
  readonly recipientId?: string
}

type TransactionContext = {
  readonly recipients: readonly Recipient[]
  readonly rate: number
}

let sequence = 0

const buildPayout = (
  input: NewTransaction,
  { recipients, rate }: TransactionContext,
): BankPayout | undefined => {
  if (input.kind !== 'bank') return undefined
  const r = recipients.find((x) => x.id === input.recipientId)
  if (!r) throw new Error(`Unknown recipient ${String(input.recipientId)}`)
  const usdAmount = (input.amount ?? 0) * ASSETS[input.asset].price
  return {
    recipientId: r.id,
    name: r.name,
    bank: r.bank,
    last4: r.acct.slice(-4),
    country: r.country,
    method: r.country === 'US' ? r.method : 'bank transfer',
    rate,
    receive: r.country === 'NG' ? usdAmount * rate : usdAmount,
  }
}

export const createTransaction = (
  input: NewTransaction,
  context: TransactionContext,
): Transaction => {
  const now = Date.now()
  const status = input.status ?? 'success'
  const elapsed = input.elapsed ?? 0
  const total = input.total ?? 0
  const payout = buildPayout(input, context)
  const stages = stagesOf(input.kind, payout)
  sequence += 1
  return {
    id: `t${sequence}`,
    ref: generateTxRef(),
    kind: input.kind,
    asset: input.asset,
    amount: input.amount,
    fee: input.fee ?? 0,
    ts: input.ts ?? now,
    status,
    elapsed,
    total,
    checkedAt: now,
    willFail: false,
    party: input.party ?? '',
    stages,
    stage: stageFor(status, elapsed, total, stages.length),
    expiresAt: input.expiresAt,
    sessionId: input.sessionId,
    payout,
  }
}

export const isIncoming = (t: Transaction): boolean =>
  t.kind === 'dep' || t.kind === 'dl1' || t.kind === 'rcv'

/** Still changing: in progress or awaiting payment. */
export const isLive = (t: Transaction): boolean =>
  t.status === 'pending' || t.status === 'open'

export const isProblem = (t: Transaction): boolean =>
  t.status === 'failed' || t.status === 'expired'

const TITLES: Record<Exclude<TxKind, 'bank' | 'dep'>, string> = {
  dl1: 'On-chain deposit',
  rcv: 'Received from Pila user',
  user: 'Sent to Pila user',
  inv: 'Paid Fiber invoice',
  l1: 'Sent to CKB address',
}

export const txTitle = (t: Transaction): string => {
  if (t.kind === 'bank')
    return t.payout?.country === 'NG'
      ? 'NGN bank withdrawal'
      : 'US bank withdrawal'
  if (t.kind === 'dep')
    return t.status === 'open' || t.status === 'expired'
      ? 'Fiber invoice'
      : 'Fiber deposit'
  return TITLES[t.kind]
}

export const txParty = (t: Transaction): string => {
  switch (t.kind) {
    case 'dep':
      return 'Via Fiber invoice'
    case 'dl1':
      return `From ${shorten(t.party, 10, 6)}`
    case 'rcv':
      return `From ${t.party}`
    case 'user':
      return `To ${t.party}`
    case 'inv':
      return `Invoice ${shorten(t.party, 10, 4)}`
    case 'l1':
      return `To ${shorten(t.party, 10, 6)}`
    case 'bank':
      return `${t.payout?.name} · ${t.payout?.bank} ••${t.payout?.last4}`
  }
}

/** Amount with its token, or "Any amount" for open-amount invoices. */
export const txAmountText = (t: Transaction): string =>
  t.amount == null ? 'Any amount' : assetAmount(t.amount, t.asset)

export const txSign = (t: Transaction): string => {
  if (t.amount == null) return ''
  return isIncoming(t) ? '+' : '−'
}

export const txAmountClass = (t: Transaction): string => {
  if (isProblem(t)) return 'text-mu2 line-through'
  if (t.status === 'open') return 'text-mu'
  if (isIncoming(t)) return 'text-gn'
  return ''
}

/** Direction icon shared by the badge and the progress spinner. */
export const txDirectionIcon = (t: Transaction): 'down' | 'bank' | 'up' => {
  if (isIncoming(t)) return 'down'
  return t.kind === 'bank' ? 'bank' : 'up'
}

export const TX_FILTERS = [
  { key: 'all', label: 'All', test: () => true },
  { key: 'in', label: 'Incoming', test: isIncoming },
  { key: 'out', label: 'Outgoing', test: (t: Transaction) => !isIncoming(t) },
  { key: 'pending', label: 'In progress', test: isLive },
  { key: 'issue', label: 'Failed or expired', test: isProblem },
] as const satisfies readonly {
  key: string
  label: string
  test: (t: Transaction) => boolean
}[]

export type TxFilterKey = (typeof TX_FILTERS)[number]['key']

export const filterTransactions = (
  txs: readonly Transaction[],
  filter: TxFilterKey,
  query: string,
): Transaction[] => {
  const test =
    TX_FILTERS.find((f) => f.key === filter)?.test ?? TX_FILTERS[0].test
  const q = query.trim().toLowerCase()
  return txs
    .filter(test)
    .filter(
      (t) =>
        !q ||
        [txTitle(t), txParty(t), t.asset, t.ref, t.party]
          .join(' ')
          .toLowerCase()
          .includes(q),
    )
}

export type DayGroup = {
  readonly day: string
  readonly items: Transaction[]
}

export const groupByDay = (txs: readonly Transaction[]): DayGroup[] =>
  txs.reduce<DayGroup[]>((groups, t) => {
    const day = dayLabel(t.ts)
    const group = groups.find((g) => g.day === day)
    if (group) group.items.push(t)
    else groups.push({ day, items: [t] })
    return groups
  }, [])
