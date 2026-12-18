import { fromApiAsset, toNumber } from '#/lib/api-assets'
import { stageFor, stagesOf } from '#/lib/transactions'
import { bankWithdrawFee } from '#/lib/withdraw'
import type {
  Deposit,
  DepositStatus,
  FaucetClaim,
  L1Deposit,
  L1DepositStatus,
  Offramp,
  OfframpStatus,
  PayoutRail,
  Transfer,
  TransferStatus,
} from '#/types/api'
import type { BankPayout, Transaction, TxKind, TxStatus } from '#/types/wallet'

/*
 * The wallet's activity is five API resources: deposits (Fiber invoices),
 * L1 deposits (to the user's CKB address), faucet claims (testnet ledger credits),
 * transfers (to Pila users, over Fiber and on chain) and off-ramps (bank payouts).
 * Each becomes the app's Transaction; its id says which one it came from.
 */

export const ACTIVITY_SOURCES = ['dep', 'dl1', 'fct', 'trf', 'off'] as const
export type ActivitySource = (typeof ACTIVITY_SOURCES)[number]

export const activityId = (source: ActivitySource, id: string): string =>
  `${source}_${id}`

export const parseActivityId = (
  txId: string,
): { readonly source: ActivitySource; readonly id: string } | null => {
  const [source, ...rest] = txId.split('_')
  const id = rest.join('_')
  const known = ACTIVITY_SOURCES.find((s) => s === source)
  return known && id ? { source: known, id } : null
}

const build = (
  base: Omit<Transaction, 'stages' | 'stage'>,
  pendingStage?: number,
): Transaction => {
  const stages = stagesOf(base.kind, base.payout)
  return {
    ...base,
    stages,
    stage: stageFor(base.status, stages.length, pendingStage),
  }
}

/* ---------- deposits ---------- */

const DEPOSIT_STATUS: Record<DepositStatus, TxStatus> = {
  open: 'open',
  paid: 'success',
  expired: 'expired',
  cancelled: 'expired',
}

export const depositToTx = (d: Deposit, checkedAt: number): Transaction =>
  build({
    id: activityId('dep', d.id),
    ref: d.paymentHash,
    kind: 'dep',
    asset: fromApiAsset(d.asset),
    amount: toNumber(d.amount),
    fee: 0,
    ts: Date.parse(d.createdAt),
    status: DEPOSIT_STATUS[d.status],
    checkedAt,
    party: d.invoice,
    expiresAt: Date.parse(d.expiresAt),
    sessionId: d.shortId ?? undefined,
  })

/* ---------- L1 deposits ---------- */

const L1_DEPOSIT_STATUS: Record<L1DepositStatus, TxStatus> = {
  pending: 'pending',
  credited: 'success',
}

export const l1DepositToTx = (d: L1Deposit, checkedAt: number): Transaction =>
  build({
    id: activityId('dl1', d.id),
    ref: d.txHash,
    kind: 'dl1',
    asset: fromApiAsset(d.asset),
    amount: toNumber(d.amount),
    fee: 0,
    ts: Date.parse(d.createdAt),
    status: L1_DEPOSIT_STATUS[d.status],
    checkedAt,
    party: d.txHash,
  })

/* ---------- faucet claims ---------- */

export const faucetClaimToTx = (
  claim: FaucetClaim,
  checkedAt: number,
): Transaction =>
  build({
    id: activityId('fct', claim.id),
    ref: claim.id,
    kind: 'fct',
    asset: fromApiAsset(claim.asset),
    amount: toNumber(claim.amount),
    fee: 0,
    ts: Date.parse(claim.createdAt),
    status: 'success',
    checkedAt,
    party: 'Pila testnet faucet',
  })

/* ---------- transfers ---------- */

const TRANSFER_STATUS: Record<TransferStatus, TxStatus> = {
  pending: 'pending',
  succeeded: 'success',
  failed: 'failed',
}

const PILA_USER = 'a Pila user'

const transferKind = (t: Transfer): TxKind => {
  if (t.direction === 'received') return 'rcv'
  if (t.kind === 'onchain') return 'l1'
  if (t.kind === 'external') return 'inv'
  // Paying another Pila user's invoice settles internally but is still an invoice payment.
  return t.destination?.toLowerCase().startsWith('fib') ? 'inv' : 'user'
}

const transferParty = (t: Transfer, kind: TxKind): string =>
  kind === 'inv' || kind === 'l1'
    ? (t.destination ?? '')
    : (t.counterpartyEmail ?? PILA_USER)

export const transferToTx = (t: Transfer, checkedAt: number): Transaction => {
  const kind = transferKind(t)
  // Pending and failed sends hold (then return) the full fee reserve.
  const fee = toNumber(t.status === 'succeeded' ? t.fee : t.feeReserve) ?? 0
  return build({
    id: activityId('trf', t.id),
    ref: t.txHash ?? t.paymentHash ?? t.id,
    kind,
    asset: fromApiAsset(t.asset),
    amount: toNumber(t.amount),
    fee: t.direction === 'sent' ? fee : 0,
    ts: Date.parse(t.createdAt),
    status: TRANSFER_STATUS[t.status],
    checkedAt,
    party: transferParty(t, kind),
  })
}

/* ---------- off-ramps ---------- */

const OFFRAMP_STATUS: Record<OfframpStatus, TxStatus> = {
  pending: 'pending',
  processing: 'pending',
  completed: 'success',
  failed: 'failed',
  reversed: 'failed',
}

/** pending: converting; processing: the bank transfer is out. */
const OFFRAMP_STAGE: Record<OfframpStatus, number> = {
  pending: 1,
  processing: 2,
  completed: 3,
  failed: 2,
  reversed: 2,
}

const RAIL_LABEL: Record<PayoutRail, string> = {
  nip: 'bank transfer',
  ach: 'ACH',
  wire: 'Wire',
}

const offrampPayout = (o: Offramp): BankPayout => ({
  recipientId: o.recipient.id ?? '',
  name: o.recipient.nickname || o.recipient.accountName,
  bank: o.recipient.bankName,
  last4: o.recipient.accountNumber.slice(-4),
  country: o.recipient.country,
  method: RAIL_LABEL[o.rail],
  rate: toNumber(o.rates.usdNgn) ?? 0,
  receive: toNumber(o.fiat.amount) ?? 0,
})

export const offrampToTx = (o: Offramp, checkedAt: number): Transaction => {
  const asset = fromApiAsset(o.asset)
  const amount = toNumber(o.amount)
  return build(
    {
      id: activityId('off', o.id),
      ref: o.reference,
      kind: 'bank',
      asset,
      amount,
      fee: amount ? bankWithdrawFee(amount, asset) : 0,
      ts: Date.parse(o.createdAt),
      status: OFFRAMP_STATUS[o.status],
      checkedAt,
      party: o.recipient.accountNumber,
      payout: offrampPayout(o),
    },
    OFFRAMP_STAGE[o.status],
  )
}

/* ---------- merged list ---------- */

type Sourced<T> = { readonly data: readonly T[]; readonly checkedAt: number }

/** All activity, newest first. */
export const mergeActivity = (
  deposits: Sourced<Deposit>,
  l1Deposits: Sourced<L1Deposit>,
  faucetClaims: Sourced<FaucetClaim>,
  transfers: Sourced<Transfer>,
  offramps: Sourced<Offramp>,
): Transaction[] => {
  const depositHashes = new Set(deposits.data.map((d) => d.paymentHash))
  // When another Pila user pays your invoice, the paid deposit already shows it.
  const ownInvoicePayment = (t: Transfer) =>
    t.direction === 'received' &&
    t.paymentHash !== null &&
    depositHashes.has(t.paymentHash)
  return [
    ...deposits.data.map((d) => depositToTx(d, deposits.checkedAt)),
    ...l1Deposits.data.map((d) => l1DepositToTx(d, l1Deposits.checkedAt)),
    ...faucetClaims.data.map((c) => faucetClaimToTx(c, faucetClaims.checkedAt)),
    ...transfers.data
      .filter((t) => !ownInvoicePayment(t))
      .map((t) => transferToTx(t, transfers.checkedAt)),
    ...offramps.data.map((o) => offrampToTx(o, offramps.checkedAt)),
  ].sort((a, b) => b.ts - a.ts)
}

/** The API marks unpaid invoices expired on its next sweep; show it at once. */
export const withExpiry = (tx: Transaction, now: number): Transaction =>
  tx.status === 'open' && tx.expiresAt !== undefined && tx.expiresAt <= now
    ? { ...tx, status: 'expired', stage: 0 }
    : tx

export const isLiveDeposit = (d: Deposit): boolean =>
  d.status === 'open' && Date.parse(d.expiresAt) > Date.now()

export const isLiveL1Deposit = (d: L1Deposit): boolean => d.status === 'pending'

export const isLiveTransfer = (t: Transfer): boolean => t.status === 'pending'

export const isLiveOfframp = (o: Offramp): boolean =>
  o.status === 'pending' || o.status === 'processing'
