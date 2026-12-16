import { AssetIcon } from '#/components/assets/asset-icon'
import { LockedNote } from '#/components/sheet/parts/panels'
import {
  feeText,
  rateRow,
  receiveText,
} from '#/components/sheet/parts/withdraw-quote'
import { SheetFooter } from '#/components/ui/sheet-footer'
import { SummaryList } from '#/components/ui/summary-list'
import { assetAmount, usdValue } from '#/lib/assets'
import { usd } from '#/lib/format'
import { destinationInfo, withdrawEta, withdrawFee } from '#/lib/withdraw'
import { confirmWithdraw } from '#/stores/actions'
import { selectRecipient, useFlowStore } from '#/stores/flow-store'
import { useWalletStore } from '#/stores/wallet-store'

export const WithdrawReviewView = () => {
  const withdraw = useFlowStore((s) => s.withdraw)
  const recipients = useWalletStore((s) => s.recipients)
  const rate = useWalletStore((s) => s.rate)

  const { asset, dest, parsed } = withdraw
  const amount = parseFloat(withdraw.amount)
  const bank = dest === 'bank'
  const recipient = bank ? selectRecipient(withdraw, recipients) : undefined
  const fee = withdrawFee(dest, recipient, asset)
  const info = destinationInfo(withdraw, recipient)
  const quote = { dest, recipient, asset, amount, fee, rate }

  return (
    <>
      <div className="pt-2 pb-1 text-center">
        <AssetIcon asset={asset} className="mx-auto size-[52px]" />
        <div className="mt-2.5 text-[38px] leading-[1.1] font-bold tracking-[-.035em]">
          {assetAmount(amount, asset)}
        </div>
        <div className="text-mu">≈ {usd(usdValue(amount, asset))}</div>
        {dest === 'inv' ? (
          <LockedNote>
            {withdraw.fixed
              ? 'Amount and token set by the invoice'
              : 'Token set by the invoice'}
          </LockedNote>
        ) : null}
      </div>
      <SummaryList
        rows={[
          ['To', bank ? info.label : `${info.label}: ${info.value}`],
          dest === 'inv' && parsed?.status === 'ok'
            ? ['For', parsed.meta.description || 'No description']
            : null,
          recipient ? ['Account', info.value] : null,
          ['Fee', feeText(fee, asset)],
          rateRow(recipient, rate),
          ['They receive', receiveText(quote)],
          ['Arrives', withdrawEta(dest, recipient)],
          ['Total from wallet', assetAmount(amount + fee, asset)],
        ]}
      />
      <SheetFooter onClick={confirmWithdraw}>
        {bank ? 'Confirm withdrawal' : 'Confirm and send'}
      </SheetFooter>
    </>
  )
}
