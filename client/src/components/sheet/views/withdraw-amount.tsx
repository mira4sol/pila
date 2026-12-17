import { AmountBox, AmountMeta } from '#/components/sheet/parts/amount-box'
import { AssetBadge, AssetSelect } from '#/components/sheet/parts/asset-select'
import { DestinationSummary, LockedNote } from '#/components/sheet/parts/panels'
import { quoteRows } from '#/components/sheet/parts/withdraw-quote'
import { SheetFooter } from '#/components/ui/sheet-footer'
import { SummaryList } from '#/components/ui/summary-list'
import { ErrorText, Label } from '#/components/ui/typography'
import { useBalances } from '#/hooks/use-balances'
import { useDesktopAutofocus } from '#/hooks/use-desktop-autofocus'
import { useRecipients } from '#/hooks/use-recipients'
import { useWithdrawQuote } from '#/hooks/use-withdraw-quote'
import { ASSETS, assetAmount } from '#/lib/assets'
import { decimalPlaces, sanitizeAmount } from '#/lib/format'
import { destinationInfo } from '#/lib/withdraw'
import { setMaxAmount } from '#/stores/actions'
import { selectRecipient, useFlowStore } from '#/stores/flow-store'
import type { WithdrawFlow } from '#/stores/flow-store'
import { useUiStore } from '#/stores/ui-store'

/** Validation message for the amount, or '' when it is fine. */
const amountError = (
  w: WithdrawFlow,
  balance: number | undefined,
  fee: number,
): string => {
  const { decimals } = ASSETS[w.asset]
  const a = parseFloat(w.amount)
  if (w.amount && decimalPlaces(w.amount) > decimals)
    return `${w.asset} allows up to ${decimals} decimal places.`
  if (balance !== undefined && a > 0 && a + fee > balance + 1e-12)
    return `That's more than your ${assetAmount(balance, w.asset)}${fee ? `, counting the ${assetAmount(fee, w.asset)} fee` : ''}.`
  return ''
}

export const WithdrawAmountView = () => {
  const withdraw = useFlowStore((s) => s.withdraw)
  const patch = useFlowStore((s) => s.patchWithdraw)
  const goTo = useUiStore((s) => s.goTo)
  const { recipients } = useRecipients()
  const { balances } = useBalances()
  const inputRef = useDesktopAutofocus<HTMLInputElement>()

  const { asset } = withdraw
  const recipient = selectRecipient(withdraw, recipients)
  const quote = useWithdrawQuote(withdraw, recipient)
  const balance = balances?.[asset]
  const amount = parseFloat(withdraw.amount)
  const error = amountError(withdraw, balance, quote.fee) || quote.error
  const valid = amount > 0 && balance !== undefined && !error

  return (
    <>
      <DestinationSummary info={destinationInfo(withdraw, recipient)} />
      <Label htmlFor="amt">You send</Label>
      <AmountBox
        id="amt"
        ref={inputRef}
        invalid={Boolean(error)}
        aria-describedby="ameta"
        value={withdraw.amount}
        onChange={(e) =>
          patch({ amount: sanitizeAmount(e.currentTarget.value) })
        }
        trailing={
          withdraw.locked ? (
            <AssetBadge asset={asset} />
          ) : (
            <AssetSelect value={asset} onChange={(a) => patch({ asset: a })} />
          )
        }
      />
      {withdraw.locked ? (
        <LockedNote>The invoice sets the token</LockedNote>
      ) : null}
      <AmountMeta id="ameta">
        {error ? (
          <ErrorText className="m-0">{error}</ErrorText>
        ) : (
          <span>
            {balance === undefined
              ? 'Checking your balance…'
              : `Available ${assetAmount(balance, asset)}`}
          </span>
        )}
        <button
          type="button"
          onClick={setMaxAmount}
          className="min-h-[34px] flex-none rounded-full bg-acs px-3.5 text-[13px] font-bold text-ac"
        >
          Max
        </button>
      </AmountMeta>
      <div>
        {amount > 0 ? (
          <SummaryList
            rows={quoteRows({
              dest: withdraw.dest,
              recipient,
              asset,
              fee: quote.fee,
              rate: quote.rate,
              receive: quote.receive,
              l1Internal: withdraw.l1Internal,
            })}
          />
        ) : null}
      </div>
      <SheetFooter onClick={() => valid && goTo('w-review')} disabled={!valid}>
        Review
      </SheetFooter>
    </>
  )
}
