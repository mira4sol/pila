import { AssetIcon } from '#/components/assets/asset-icon'
import { LinkButton } from '#/components/ui/button'
import { PANEL_CLASS } from '#/components/ui/card'
import { Spinner } from '#/components/ui/spinner'
import { SummaryList } from '#/components/ui/summary-list'
import { ErrorText } from '#/components/ui/typography'
import { useUsdValue } from '#/hooks/use-rates'
import { assetAmount } from '#/lib/assets'
import { cn } from '#/lib/cn'
import { MINUTE, shorten, usd } from '#/lib/format'
import { retryInvoiceRead } from '#/stores/actions'
import { useFlowStore } from '#/stores/flow-store'
import type { InvoiceMeta } from '#/types/wallet'

const expiresText = (expiresAt: number): string => {
  const mins = Math.max(0, Math.ceil((expiresAt - Date.now()) / MINUTE))
  return mins >= 60
    ? `in ${Math.floor(mins / 60)}h ${mins % 60}m`
    : `in ${mins} min`
}

const InvoiceDetails = ({
  meta,
  error,
}: {
  readonly meta: InvoiceMeta
  readonly error: string
}) => {
  const usdValue = useUsdValue()
  return (
    <div className={cn(PANEL_CLASS, 'mt-3 px-4 py-3.5')}>
      <div className="flex items-center gap-3">
        <AssetIcon asset={meta.asset} />
        <span>
          {meta.amount != null ? (
            <>
              <b className="block text-[22px] font-bold tracking-[-.02em]">
                {assetAmount(meta.amount, meta.asset)}
              </b>
              <small className="text-[13px] text-mu">
                ≈ {usd(usdValue(meta.amount, meta.asset))}
              </small>
            </>
          ) : (
            <>
              <b className="block text-[22px] font-bold tracking-[-.02em]">
                {meta.asset}
              </b>
              <small className="text-[13px] text-mu">
                No amount set. You choose it next.
              </small>
            </>
          )}
        </span>
      </div>
      <SummaryList
        plain
        rows={[
          ['For', meta.description || 'No description'],
          meta.payee
            ? [
                'Pays node',
                <span key="payee" className="font-mono">
                  {shorten(meta.payee, 8, 6)}
                </span>,
              ]
            : null,
          [
            'Expires',
            meta.expiresAt === null ? 'No expiry' : expiresText(meta.expiresAt),
          ],
        ]}
      />
      {error ? (
        <ErrorText className="mx-0.5 mt-2.5 mb-0">{error}</ErrorText>
      ) : null}
    </div>
  )
}

/** Result of reading a pasted Fiber invoice (`#pinv`). */
export const ParsedInvoicePanel = () => {
  const parsed = useFlowStore((s) => s.withdraw.parsed)
  if (!parsed) return null
  if (parsed.status === 'loading')
    return (
      <div
        role="status"
        className={cn(
          PANEL_CLASS,
          'mt-3 flex items-center gap-2.5 px-4 py-3.5 text-[14px] font-semibold text-mu',
        )}
      >
        <Spinner size="sm" className="text-ac" />
        Reading invoice…
      </div>
    )
  if (parsed.status === 'fail')
    return (
      <div
        role="alert"
        className="mt-3 flex items-center justify-between gap-2.5 rounded-2xl border border-rd bg-[rgba(255,93,85,.06)] px-4 py-3.5 text-[14px] text-rd"
      >
        <span>We couldn’t read this invoice just now.</span>
        <LinkButton className="m-0 flex-none" onClick={retryInvoiceRead}>
          Try again
        </LinkButton>
      </div>
    )
  return <InvoiceDetails meta={parsed.meta} error={parsed.error} />
}
