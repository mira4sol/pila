import { AssetIcon } from '#/components/assets/asset-icon'
import { LockedNote } from '#/components/sheet/parts/panels'
import { feeText, rateRow } from '#/components/sheet/parts/withdraw-quote'
import { SheetFooter } from '#/components/ui/sheet-footer'
import { SummaryList } from '#/components/ui/summary-list'
import { ErrorText, Hint } from '#/components/ui/typography'
import { useRecipients } from '#/hooks/use-recipients'
import { useUsdValue } from '#/hooks/use-rates'
import { useWithdrawQuote } from '#/hooks/use-withdraw-quote'
import { assetAmount } from '#/lib/assets'
import { usd } from '#/lib/format'
import { destinationInfo, withdrawEta } from '#/lib/withdraw'
import { confirmWithdraw } from '#/stores/actions'
import { selectRecipient, useFlowStore } from '#/stores/flow-store'

export const WithdrawReviewView = () => {
  const withdraw = useFlowStore((s) => s.withdraw)
  const { recipients } = useRecipients()
  const usdValue = useUsdValue()

  const { asset, dest, parsed, nearbyMethod, nearbyStage } = withdraw
  const amount = parseFloat(withdraw.amount)
  const bank = dest === 'bank'
  const nearby = dest === 'nearby'
  const recipient = bank ? selectRecipient(withdraw, recipients) : undefined
  const quote = useWithdrawQuote(withdraw, recipient)
  const info = destinationInfo(withdraw, recipient)
  const offline = typeof navigator !== 'undefined' && !navigator.onLine

  return (
    <>
      <div className="pt-2 pb-1 text-center">
        <AssetIcon asset={asset} className="mx-auto size-[52px]" />
        <div className="mt-2.5 text-[38px] leading-[1.1] font-bold tracking-[-.035em]">
          {assetAmount(amount, asset)}
        </div>
        <div className="text-mu">≈ {usd(usdValue(amount, asset))}</div>
        {dest === 'inv' || nearby ? (
          <LockedNote>
            {nearby
              ? offline
                ? 'Signed offline on this device · settled by receiver'
                : 'Amount and token set by nearby invoice'
              : withdraw.fixed
                ? 'Amount and token set by the invoice'
                : 'Token set by the invoice'}
          </LockedNote>
        ) : null}
      </div>
      <SummaryList
        rows={[
          ['To', bank ? info.label : `${info.label}: ${info.value}`],
          nearby
            ? ['Method', nearbyMethod === 'nfc' ? 'NFC tap' : 'Bluetooth LE']
            : null,
          dest === 'inv' && parsed?.status === 'ok'
            ? ['For', parsed.meta.description || 'No description']
            : null,
          recipient ? ['Account', info.value] : null,
          ['Fee', feeText(quote.fee, asset, dest)],
          rateRow(recipient, quote.rate),
          ['They receive', quote.receive],
          ['Arrives', withdrawEta(dest, recipient, withdraw.l1Internal)],
          ['Total from wallet', assetAmount(amount + quote.fee, asset)],
        ]}
      />
      {quote.error ? (
        <ErrorText className="mx-0.5 mt-2.5 mb-0">{quote.error}</ErrorText>
      ) : dest === 'l1' && !withdraw.l1Internal ? (
        <Hint className="mx-0.5 mt-2.5 mb-0">
          On-chain sends cannot be reversed. Check the address before you
          confirm.
        </Hint>
      ) : null}
      <SheetFooter
        onClick={() => void confirmWithdraw()}
        disabled={Boolean(quote.error) || (dest === 'l1' && quote.isQuoting)}
        busy={withdraw.submitting}
        busyLabel={
          nearby
            ? nearbyStage || 'Signing & sending…'
            : bank
              ? 'Starting withdrawal…'
              : 'Sending…'
        }
      >
        {bank
          ? 'Confirm withdrawal'
          : nearby
            ? 'Confirm and pay'
            : 'Confirm and send'}
      </SheetFooter>
    </>
  )
}
