import { useQuery } from '@tanstack/react-query'
import { useDebouncedValue } from '#/hooks/use-debounced-value'
import { useRates } from '#/hooks/use-rates'
import { toApiAmount, toApiAsset, toNumber } from '#/lib/api-assets'
import { assetAmount } from '#/lib/assets'
import { ngn, usd } from '#/lib/format'
import { errorMessage } from '#/lib/http-client'
import { offrampQuoteQuery, onchainPreviewQuery } from '#/lib/queries'
import { railFor } from '#/lib/recipients'
import { withdrawFeeOf } from '#/stores/flow-store'
import type { WithdrawFlow } from '#/stores/flow-store'
import type { OfframpInput, OnchainPreviewInput } from '#/types/api'
import type { Recipient } from '#/types/wallet'

export type WithdrawQuote = {
  /** Network fee in the sending asset (most it can be, for invoices). */
  readonly fee: number
  /** Naira per dollar for NGN payouts; null when unknown. */
  readonly rate: number | null
  /** What the receiver gets, formatted in their currency. */
  readonly receive: string
  /** Why the server will not take this bank withdrawal, if it won't. */
  readonly error: string
  readonly isQuoting: boolean
}

const QUOTE_DEBOUNCE_MS = 400

const quoteInput = (
  w: WithdrawFlow,
  recipient: Recipient | undefined,
  amount: string,
): OfframpInput | null => {
  if (w.dest !== 'bank' || !recipient || !(parseFloat(amount) > 0)) return null
  return {
    asset: toApiAsset(w.asset),
    amount: toApiAmount(amount),
    recipientId: recipient.id,
    rail: railFor(recipient),
  }
}

const onchainInput = (
  w: WithdrawFlow,
  amount: string,
): OnchainPreviewInput | null => {
  const address = w.address.trim()
  if (w.dest !== 'l1' || !address || !(parseFloat(amount) > 0)) return null
  return {
    asset: toApiAsset(w.asset),
    amount: toApiAmount(amount),
    address,
  }
}

/** Fee, rate and "they receive" for the withdrawal being set up; bank and L1 sends are quoted by the API. */
export const useWithdrawQuote = (
  w: WithdrawFlow,
  recipient: Recipient | undefined,
): WithdrawQuote => {
  const rates = useRates()
  const amountText = useDebouncedValue(w.amount, QUOTE_DEBOUNCE_MS)
  const input = quoteInput(w, recipient, amountText)
  const quote = useQuery({
    ...offrampQuoteQuery(
      input ?? { asset: 'CKB', amount: '0', recipientId: '' },
    ),
    enabled: input !== null,
    retry: false,
  })
  const chainInput = onchainInput(w, amountText)
  const chain = useQuery({
    ...onchainPreviewQuery(chainInput ?? { asset: 'CKB', address: '' }),
    enabled: chainInput !== null,
    retry: false,
  })

  const amount = parseFloat(w.amount) || 0
  const fee = withdrawFeeOf(w)
  const settled = amountText === w.amount
  const data = settled ? quote.data : undefined
  const rate = toNumber(data?.rates.usdNgn) ?? rates?.usdNgn ?? null

  const estimate = (): string => {
    if (!recipient) return assetAmount(amount, w.asset)
    const dollars = amount * (rates?.prices[w.asset] ?? 0)
    if (recipient.country === 'US') return usd(dollars)
    return rate === null ? '₦—' : ngn(dollars * rate)
  }
  const receive = data
    ? data.fiat.currency === 'NGN'
      ? ngn(toNumber(data.fiat.amount) ?? 0)
      : usd(toNumber(data.fiat.amount) ?? 0)
    : estimate()

  if (chainInput) {
    const preview = settled ? chain.data : undefined
    const chainError =
      settled && chain.isError
        ? errorMessage(chain.error)
        : preview && !preview.payable
          ? (preview.problem ?? 'Cannot send this amount.')
          : ''
    return {
      fee: preview?.fee ? (toNumber(preview.fee) ?? fee) : fee,
      rate,
      receive: assetAmount(amount, w.asset),
      error: chainError,
      isQuoting: !settled || chain.isFetching,
    }
  }

  return {
    fee,
    rate,
    receive,
    error: input && settled && quote.isError ? errorMessage(quote.error) : '',
    isQuoting: input !== null && (!settled || quote.isFetching),
  }
}
