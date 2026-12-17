import { Link } from '@tanstack/react-router'
import { AssetIcon } from '#/components/assets/asset-icon'
import { Button } from '#/components/ui/button'
import { Icon } from '#/components/ui/icon'
import { Pill } from '#/components/ui/pill'
import { SummaryList } from '#/components/ui/summary-list'
import { useRates } from '#/hooks/use-rates'
import { ASSETS, assetAmount } from '#/lib/assets'
import { fromApiAsset, toNumber } from '#/lib/api-assets'
import { cn } from '#/lib/cn'
import { formatDateTime, usd } from '#/lib/format'
import type { PaymentLink } from '#/types/api'
import type { IconName } from '#/types/icon'

const formatNetwork = (network: string): string =>
  network ? network[0].toUpperCase() + network.slice(1) : 'Fiber'

type TerminalStateProps = {
  readonly link: PaymentLink
  readonly status: 'paid' | 'expired' | 'cancelled'
  readonly signedIn: boolean
}

const STATE_CONFIG: Record<
  TerminalStateProps['status'],
  {
    readonly icon: IconName
    readonly badgeClass: string
    readonly pillTone: 'success' | 'danger' | 'muted'
    readonly pillLabel: string
    readonly title: string
    readonly subtitle: string
  }
> = {
  paid: {
    icon: 'check',
    badgeClass: 'bg-gns text-gn animate-pop',
    pillTone: 'success',
    pillLabel: 'Paid',
    title: 'Payment received',
    subtitle:
      'This Fiber invoice has been settled. No further action is needed.',
  },
  expired: {
    icon: 'clock',
    badgeClass: 'bg-rds text-rd',
    pillTone: 'danger',
    pillLabel: 'Expired',
    title: 'Payment link expired',
    subtitle:
      'This Fiber invoice is no longer payable. Ask the recipient to create a new payment link.',
  },
  cancelled: {
    icon: 'x',
    badgeClass: 'bg-s3 text-mu',
    pillTone: 'muted',
    pillLabel: 'Cancelled',
    title: 'Payment link cancelled',
    subtitle: 'This Fiber invoice was cancelled and can no longer be paid.',
  },
}

/** Terminal checkout receipt or notice for paid, expired, and cancelled links. */
export const PaymentLinkTerminalState = ({
  link,
  status,
  signedIn,
}: TerminalStateProps) => {
  const rates = useRates()
  const asset = fromApiAsset(link.asset)
  const amountNum = toNumber(link.amount)
  const usdPrice = rates?.prices[asset] ?? null
  const usdEstimate =
    amountNum != null && usdPrice != null ? usd(amountNum * usdPrice) : null
  const cfg = STATE_CONFIG[status]
  const expiredAtMs = Date.parse(link.expiresAt)
  const paidAtMs = link.paidAt ? Date.parse(link.paidAt) : null

  return (
    <div className="mx-auto max-w-[520px] animate-fade-up overflow-hidden rounded-[28px] border border-ln bg-s1 p-6 shadow-[0_32px_100px_rgba(0,0,0,.55)] dt:p-9">
      <div className="text-center">
        <div
          className={cn(
            'mx-auto grid size-[76px] place-items-center rounded-full',
            cfg.badgeClass,
          )}
        >
          <Icon name={cfg.icon} className="size-9" strokeWidth={2.3} />
        </div>
        <div className="mt-4">
          <Pill tone={cfg.pillTone}>{cfg.pillLabel}</Pill>
        </div>
        <h1 className="mt-3 text-[26px] leading-[1.15] tracking-[-.03em] dt:text-[30px]">
          {cfg.title}
        </h1>
        <p className="mx-auto mt-2 max-w-[38ch] text-[14px] text-mu">
          {cfg.subtitle}
        </p>
      </div>

      {/* Requested amount recap */}
      <div
        className={cn(
          'mt-6 flex items-center justify-between gap-3 rounded-2xl border border-ln bg-s2 px-4 py-3.5',
          status !== 'paid' && 'opacity-80',
        )}
      >
        <div className="flex items-center gap-3">
          <AssetIcon asset={asset} className="size-10" />
          <div>
            <div className="text-[12px] font-medium text-mu">
              {status === 'paid' ? 'Amount paid' : 'Requested amount'}
            </div>
            <div className="text-[19px] leading-tight font-bold tracking-[-.02em]">
              {amountNum != null
                ? assetAmount(amountNum, asset)
                : `${link.amount} ${asset}`}
            </div>
          </div>
        </div>
        <div className="text-right">
          <div className="text-[12px] text-mu">
            {link.assetName || ASSETS[asset].full}
          </div>
          {usdEstimate ? (
            <div className="text-[13px] font-medium text-mu2">
              ≈ {usdEstimate}
            </div>
          ) : null}
        </div>
      </div>

      <SummaryList
        rows={[
          [
            'Network',
            <span
              key="net"
              className="inline-flex items-center gap-1.5 text-tx"
            >
              <Icon name="bolt" className="size-3.5 text-ac" />
              Fiber · {formatNetwork(link.network)}
            </span>,
          ],
          paidAtMs != null && !Number.isNaN(paidAtMs)
            ? ['Paid at', formatDateTime(paidAtMs)]
            : null,
          status === 'expired' && !Number.isNaN(expiredAtMs)
            ? ['Expired at', formatDateTime(expiredAtMs)]
            : null,
          [
            'Link ID',
            <code key="id" className="text-[13px] text-mu">
              {link.shortId}
            </code>,
          ],
        ]}
      />

      <div className="mt-6">
        <Link to={signedIn ? '/app' : '/login'} className="block no-underline">
          <Button variant="secondary" wide>
            <Icon name="wallet" className="size-[18px]" />
            {signedIn ? 'Back to Pila wallet' : 'Log in to Pila'}
          </Button>
        </Link>
      </div>
    </div>
  )
}

type ErrorStateProps = {
  readonly notFound: boolean
  readonly message: string
  readonly signedIn: boolean
  readonly onRetry: () => void
}

/** 404 or network error state for /payment/$shortId. */
export const PaymentLinkErrorState = ({
  notFound,
  message,
  signedIn,
  onRetry,
}: ErrorStateProps) => (
  <div
    role="alert"
    className="mx-auto max-w-[480px] animate-fade-up rounded-[28px] border border-ln bg-s1 p-7 text-center shadow-[0_32px_100px_rgba(0,0,0,.55)] dt:p-9"
  >
    <div
      className={cn(
        'mx-auto grid size-[72px] place-items-center rounded-full',
        notFound ? 'bg-s3 text-mu' : 'bg-rds text-rd',
      )}
    >
      <Icon name={notFound ? 'link' : 'x'} className="size-8" />
    </div>
    <h1 className="mt-4 text-[25px] leading-[1.15] tracking-[-.03em]">
      {notFound ? 'Payment link not found' : 'Couldn’t load payment'}
    </h1>
    <p className="mx-auto mt-2 max-w-[36ch] text-[14px] text-mu">
      {notFound
        ? 'Check the link you were sent, or ask the recipient to generate a new payment link.'
        : message}
    </p>
    <div className="mt-6 grid gap-2.5">
      {!notFound ? (
        <Button wide onClick={onRetry}>
          Try again
        </Button>
      ) : null}
      <Link to={signedIn ? '/app' : '/login'} className="block no-underline">
        <Button variant={notFound ? 'primary' : 'secondary'} wide>
          {signedIn ? 'Open Pila wallet' : 'Go to Pila'}
        </Button>
      </Link>
    </div>
  </div>
)
