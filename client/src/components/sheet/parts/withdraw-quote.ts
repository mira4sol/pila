import type { SummaryRow } from '#/components/ui/summary-list'
import { assetAmount } from '#/lib/assets'
import { formatNumber } from '#/lib/format'
import { withdrawEta } from '#/lib/withdraw'
import type { WithdrawDestination } from '#/lib/withdraw'
import type { AssetSymbol, Recipient } from '#/types/wallet'

type QuoteRowsInput = {
  readonly dest: WithdrawDestination | null
  readonly recipient: Recipient | undefined
  readonly asset: AssetSymbol
  readonly fee: number
  /** Naira per dollar; null when unknown. */
  readonly rate: number | null
  /** What the receiver gets, already formatted. */
  readonly receive: string
}

export const feeText = (fee: number, asset: AssetSymbol): string =>
  fee ? assetAmount(fee, asset) : 'Free'

/** Rate row (NGN payouts only). */
export const rateRow = (
  recipient: Recipient | undefined,
  rate: number | null,
): SummaryRow | null =>
  recipient?.country === 'NG'
    ? ['Rate', rate === null ? '—' : `$1 = ₦${formatNumber(rate, 2)}`]
    : null

/** Fee, rate, receive and arrival rows shared by the amount and review steps. */
export const quoteRows = (input: QuoteRowsInput): (SummaryRow | null)[] => [
  ['Fee', feeText(input.fee, input.asset)],
  rateRow(input.recipient, input.rate),
  ['They receive', input.receive],
  ['Arrives', withdrawEta(input.dest, input.recipient)],
]
