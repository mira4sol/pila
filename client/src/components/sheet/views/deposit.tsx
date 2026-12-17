import { AssetIcon } from '#/components/assets/asset-icon'
import { AmountBox, AmountMeta } from '#/components/sheet/parts/amount-box'
import { CodeBox, WaitingCard } from '#/components/sheet/parts/panels'
import { BrandedQr } from '#/components/sheet/parts/qr'
import { Button } from '#/components/ui/button'
import { AssetChip } from '#/components/ui/choice-chip'
import { Icon } from '#/components/ui/icon'
import { Segmented } from '#/components/ui/segmented'
import { SheetFooter } from '#/components/ui/sheet-footer'
import { ErrorText, Hint, Label } from '#/components/ui/typography'
import { useDepositsCheckedAt } from '#/hooks/use-activity'
import { useDesktopAutofocus } from '#/hooks/use-desktop-autofocus'
import { useUsdValue } from '#/hooks/use-rates'
import { ASSETS, ASSET_ORDER, assetAmount } from '#/lib/assets'
import {
  countdown,
  decimalPlaces,
  sanitizeAmount,
  timeAgo,
  usd,
} from '#/lib/format'
import {
  copyDepositInvoice,
  createDepositInvoice,
  openDepositNearby,
  openL1Deposit,
  sharePaymentLink,
} from '#/stores/actions'
import { useNow } from '#/stores/clock-store'
import { useFlowStore } from '#/stores/flow-store'
import type { DepositFlow, DepositMethod } from '#/stores/flow-store'

/** Smallest CKB output the chain accepts (a 61-byte cell). */
const MIN_CKB_CELL = 61

const METHOD_OPTIONS = [
  { value: 'inv', label: 'Fiber invoice', caption: 'Instant, fixed amount' },
  {
    value: 'l1',
    label: 'Nervos address',
    caption: 'Any amount, on-chain',
  },
] as const satisfies readonly {
  value: DepositMethod
  label: string
  caption: string
  disabled?: boolean
}[]

const depositError = ({ amount, asset }: DepositFlow): string => {
  const { decimals } = ASSETS[asset]
  if (amount && decimalPlaces(amount) > decimals)
    return `${asset} allows up to ${decimals} decimal places.`
  if (amount && !(parseFloat(amount) > 0)) return 'Enter an amount above zero.'
  return ''
}

/** "Checked 3s ago · …" under the waiting card. */
const WaitDetail = ({
  suffix,
}: {
  readonly suffix: (now: number) => string
}) => {
  const checkedAt = useDepositsCheckedAt()
  const now = useNow()
  return <>{`Checked ${timeAgo(checkedAt, now)} · ${suffix(now)}`}</>
}

const MethodAndAsset = () => {
  const deposit = useFlowStore((s) => s.deposit)
  const patch = useFlowStore((s) => s.patchDeposit)
  return (
    <>
      <Segmented
        label="Deposit method"
        className="mb-1"
        options={METHOD_OPTIONS}
        value={deposit.method}
        disabled={deposit.busy}
        onChange={(method) => patch({ method, createError: '' })}
      />
      {deposit.method === 'inv' ? <AssetPicker /> : null}
    </>
  )
}

const AssetPicker = () => {
  const deposit = useFlowStore((s) => s.deposit)
  const patch = useFlowStore((s) => s.patchDeposit)
  return (
    <>
      <Label>Asset</Label>
      <div
        className="scrollbar-none -mx-0.5 flex gap-2 overflow-x-auto py-1"
        role="radiogroup"
        aria-label="Asset"
      >
        {ASSET_ORDER.map((asset) => (
          <AssetChip
            key={asset}
            selected={deposit.asset === asset}
            disabled={deposit.busy}
            onClick={() => patch({ asset, createError: '' })}
          >
            <AssetIcon asset={asset} className="size-[30px]" />
            {asset}
          </AssetChip>
        ))}
      </div>
    </>
  )
}

const InvoiceAmountForm = () => {
  const deposit = useFlowStore((s) => s.deposit)
  const patch = useFlowStore((s) => s.patchDeposit)
  const inputRef = useDesktopAutofocus<HTMLInputElement>()
  const usdValue = useUsdValue()
  const error = depositError(deposit)
  const amount = parseFloat(deposit.amount)
  const valid = !error && amount > 0
  const { createError } = deposit

  return (
    <>
      <Label htmlFor="damt">Amount</Label>
      <AmountBox
        id="damt"
        ref={inputRef}
        size="sm"
        invalid={Boolean(error || createError)}
        disabled={deposit.busy}
        aria-describedby="dmeta"
        value={deposit.amount}
        onChange={(e) =>
          patch({
            amount: sanitizeAmount(e.currentTarget.value),
            createError: '',
          })
        }
        trailing={<span className="font-bold text-mu">{deposit.asset}</span>}
      />
      <AmountMeta id="dmeta">
        {error || createError ? (
          <ErrorText className="m-0">{createError || error}</ErrorText>
        ) : amount > 0 ? (
          <span>≈ {usd(usdValue(amount, deposit.asset))}</span>
        ) : (
          <span>Enter how much you want to receive.</span>
        )}
      </AmountMeta>
      <Hint>
        Fiber invoices are for a set amount. Once you continue, we create the
        invoice for you to share.
      </Hint>
      <SheetFooter
        onClick={() => valid && void createDepositInvoice()}
        disabled={!valid}
        busy={deposit.busy}
        busyLabel="Creating invoice…"
      >
        Create invoice
      </SheetFooter>
    </>
  )
}

/** One address takes every asset, so the L1 path skips the asset and amount. */
const L1Intro = () => (
  <>
    <ul className="m-0 mt-3 flex flex-col gap-2 p-0 text-[14px] text-mu">
      <li className="flex items-center gap-2.5">
        <Icon name="check" />
        Send CKB, sUSD, rUSD or cWBTC from any Nervos Network wallet (testnet).
      </li>
      <li className="flex items-center gap-2.5">
        <Icon name="check" />
        Any amount. It reaches your balance after a few block confirmations.
      </li>
      <li className="flex items-center gap-2.5">
        <Icon name="check" />A CKB deposit must be at least {MIN_CKB_CELL} CKB
        (the size of one cell).
      </li>
    </ul>
    <SheetFooter onClick={openL1Deposit}>Show deposit address</SheetFooter>
  </>
)

/** Deposit step 1: choose method; for an invoice also asset and amount. */
export const DepositMainView = () => {
  const method = useFlowStore((s) => s.deposit.method)
  return (
    <>
      <MethodAndAsset />
      {method === 'inv' ? <InvoiceAmountForm /> : <L1Intro />}
    </>
  )
}

/** Deposit step 2: the invoice to share, waiting for payment. */
export const DepositInvoiceView = () => {
  const deposit = useFlowStore((s) => s.deposit)
  const usdValue = useUsdValue()
  const amount = parseFloat(deposit.amount)
  return (
    <>
      <div className="mx-0 mt-1 mb-0.5 flex items-center justify-center gap-3">
        <AssetIcon asset={deposit.asset} className="size-9" />
        <b className="text-[28px] font-bold tracking-[-.03em]">
          {assetAmount(amount, deposit.asset)}
        </b>
      </div>
      <p className="m-0 text-center text-mu">
        ≈ {usd(usdValue(amount, deposit.asset))}
      </p>
      <BrandedQr value={deposit.invoice} asset={deposit.asset} />
      <p className="text-center text-[13px] text-mu">
        Scan with any Fiber wallet to pay
      </p>
      <CodeBox value={deposit.invoice} onCopy={copyDepositInvoice} />
      <div className="mt-2.5 grid grid-cols-2 gap-2">
        <Button variant="secondary" wide data-share onClick={() => sharePaymentLink()}>
          <Icon name="link" />
          Share link
        </Button>
        <Button variant="secondary" wide onClick={() => openDepositNearby()}>
          <Icon name="nearby" />
          Receive nearby
        </Button>
      </div>
      <WaitingCard
        title="Waiting for payment"
        detail={
          <WaitDetail
            suffix={(now) =>
              `invoice expires in ${countdown(deposit.expiresAt, now)}`
            }
          />
        }
      />
      <Hint className="text-center">
        This invoice stays in Recent until it is paid or expires. Go back to
        make one for another amount.
      </Hint>
    </>
  )
}
