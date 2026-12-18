import { assetAmount } from '#/lib/assets'
import { dayLabel, shorten } from '#/lib/format'
import type { BankPayout, Transaction, TxKind, TxStatus } from '#/types/wallet'

const STAGES: Record<Exclude<TxKind, 'bank'>, readonly string[]> = {
  user: ['Submitted', 'Sending to Pila user', 'Delivered'],
  inv: ['Submitted', 'Routing over Fiber', 'Invoice paid'],
  l1: ['Submitted', 'Broadcast to Nervos', 'Confirmed on chain'],
  dep: ['Payment detected', 'Confirming channel update', 'Credited to wallet'],
  rcv: ['Received'],
  dl1: ['Seen on Nervos', 'Waiting for confirmations', 'Credited to wallet'],
  fct: ['Credited to wallet'],
}

export const stagesOf = (
  kind: TxKind,
  payout?: BankPayout,
): readonly string[] => {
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

/**
 * Which stage a transaction is at. `pendingStage` is how far the server says
 * a pending one has got; it never reaches the last (done) stage.
 */
export const stageFor = (
  status: TxStatus,
  stageCount: number,
  pendingStage = 1,
): number => {
  if (status === 'success') return stageCount - 1
  if (status === 'open' || status === 'expired') return 0
  if (status === 'failed') return Math.max(0, stageCount - 2)
  return Math.max(0, Math.min(stageCount - 2, pendingStage))
}

export const isIncoming = (t: Transaction): boolean =>
  t.kind === 'dep' || t.kind === 'dl1' || t.kind === 'fct' || t.kind === 'rcv'

/** Still changing: in progress or awaiting payment. */
export const isLive = (t: Transaction): boolean =>
  t.status === 'pending' || t.status === 'open'

export const isProblem = (t: Transaction): boolean =>
  t.status === 'failed' || t.status === 'expired'

const TITLES: Record<Exclude<TxKind, 'bank' | 'dep'>, string> = {
  dl1: 'On-chain deposit',
  fct: 'Testnet faucet',
  rcv: 'Received from Pila user',
  user: 'Sent to Pila user',
  inv: 'Paid Fiber invoice',
  l1: 'Sent to Nervos address',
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
      return 'Via Nervos address'
    case 'fct':
      return 'From Pila testnet faucet'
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
