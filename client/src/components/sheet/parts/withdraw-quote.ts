import type { SummaryRow } from '#/components/ui/summary-list'
import { assetAmount } from '#/lib/assets'
import { formatNumber } from '#/lib/format'
import { BANK_WITHDRAW_FEE_LABEL, withdrawEta } from '#/lib/withdraw'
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
  /** The CKB address belongs to a Pila user. */
  readonly l1Internal?: boolean
}

export const feeText = (
  fee: number,
  asset: AssetSymbol,
  dest?: WithdrawDestination | null,
): string => {
  if (!fee) return 'Free'
  return dest === 'bank'
    ? `${assetAmount(fee, asset)} (${BANK_WITHDRAW_FEE_LABEL})`
    : assetAmount(fee, asset)
}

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
  ['Fee', feeText(input.fee, input.asset, input.dest)],
  rateRow(input.recipient, input.rate),
  ['They receive', input.receive],
  ['Arrives', withdrawEta(input.dest, input.recipient, input.l1Internal)],
]
