import type { SummaryRow } from '#/components/ui/summary-list'
import { ASSETS, assetAmount } from '#/lib/assets'
import { formatNumber, ngn, usd } from '#/lib/format'
import { withdrawEta } from '#/lib/withdraw'
import type { WithdrawDestination } from '#/lib/withdraw'
import type { AssetSymbol, Recipient } from '#/types/wallet'

type QuoteInput = {
  readonly dest: WithdrawDestination | null
  readonly recipient: Recipient | undefined
  readonly asset: AssetSymbol
  readonly amount: number
  readonly fee: number
  readonly rate: number
}

export const feeText = (fee: number, asset: AssetSymbol): string =>
  fee ? assetAmount(fee, asset) : 'Free'

/** Rate row (NGN payouts only). */
export const rateRow = (
  recipient: Recipient | undefined,
  rate: number,
): SummaryRow | null =>
  recipient?.country === 'NG'
    ? ['Rate', `$1 = ₦${formatNumber(rate, 2)}`]
    : null

/** What the receiver gets, in their currency. */
export const receiveText = ({
  recipient,
  asset,
  amount,
  rate,
}: QuoteInput): string => {
  const usdAmount = amount * ASSETS[asset].price
  if (!recipient) return assetAmount(amount, asset)
  return recipient.country === 'NG' ? ngn(usdAmount * rate) : usd(usdAmount)
}

/** Fee, rate, receive and arrival rows shared by the amount and review steps. */
export const quoteRows = (input: QuoteInput): (SummaryRow | null)[] => [
  ['Fee', feeText(input.fee, input.asset)],
  rateRow(input.recipient, input.rate),
  ['They receive', receiveText(input)],
  ['Arrives', withdrawEta(input.dest, input.recipient)],
]
