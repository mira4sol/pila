import { AmountBox, AmountMeta } from '#/components/sheet/parts/amount-box'
import { AssetBadge, AssetSelect } from '#/components/sheet/parts/asset-select'
import { DestinationSummary, LockedNote } from '#/components/sheet/parts/panels'
import { quoteRows } from '#/components/sheet/parts/withdraw-quote'
import { SheetFooter } from '#/components/ui/sheet-footer'
import { SummaryList } from '#/components/ui/summary-list'
import { ErrorText, Label } from '#/components/ui/typography'
import { useDesktopAutofocus } from '#/hooks/use-desktop-autofocus'
import { ASSETS, assetAmount } from '#/lib/assets'
import { decimalPlaces, sanitizeAmount } from '#/lib/format'
import { destinationInfo, withdrawFee } from '#/lib/withdraw'
import { setMaxAmount } from '#/stores/actions'
import { selectRecipient, useFlowStore } from '#/stores/flow-store'
import type { WithdrawFlow } from '#/stores/flow-store'
import { useUiStore } from '#/stores/ui-store'
import { useWalletStore } from '#/stores/wallet-store'

/** Validation message for the amount, or '' when it is fine. */
const amountError = (w: WithdrawFlow, balance: number, fee: number): string => {
  const { decimals } = ASSETS[w.asset]
  const a = parseFloat(w.amount)
  if (w.amount && decimalPlaces(w.amount) > decimals)
    return `${w.asset} allows up to ${decimals} decimal places.`
  if (a > 0 && a + fee > balance + 1e-12)
    return `That's more than your ${assetAmount(balance, w.asset)}${fee ? `, counting the ${assetAmount(fee, w.asset)} fee` : ''}.`
  return ''
}

export const WithdrawAmountView = () => {
  const withdraw = useFlowStore((s) => s.withdraw)
  const patch = useFlowStore((s) => s.patchWithdraw)
  const goTo = useUiStore((s) => s.goTo)
  const recipients = useWalletStore((s) => s.recipients)
  const balances = useWalletStore((s) => s.balances)
  const rate = useWalletStore((s) => s.rate)
  const inputRef = useDesktopAutofocus<HTMLInputElement>()

  const { asset } = withdraw
  const recipient = selectRecipient(withdraw, recipients)
  const fee = withdrawFee(withdraw.dest, recipient, asset)
  const balance = balances[asset]
  const amount = parseFloat(withdraw.amount)
  const error = amountError(withdraw, balance, fee)
  const valid = amount > 0 && !error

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
          <span>Available {assetAmount(balance, asset)}</span>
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
              amount,
              fee,
              rate,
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
