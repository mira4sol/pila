import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AssetIcon } from '#/components/assets/asset-icon'
import { PilaMark } from '#/components/brand/pila-mark'
import { PilaPaySheet } from '#/components/payment-link/pila-pay-sheet'
import { PaymentLinkSkeleton } from '#/components/payment-link/payment-link-skeleton'
import {
  PaymentLinkErrorState,
  PaymentLinkTerminalState,
} from '#/components/payment-link/payment-link-status'
import { QrCode } from '#/components/sheet/parts/qr'
import { Button } from '#/components/ui/button'
import { Icon } from '#/components/ui/icon'
import { PulseDot } from '#/components/ui/spinner'
import { SummaryList } from '#/components/ui/summary-list'
import { useLiveTicker } from '#/hooks/use-app-effects'
import { useRates } from '#/hooks/use-rates'
import { fromApiAsset, toNumber } from '#/lib/api-assets'
import { ASSETS, assetAmount, formatAsset } from '#/lib/assets'
import { cn } from '#/lib/cn'
import { expiryCountdown, formatTime, MINUTE, shorten, usd } from '#/lib/format'
import { ApiError, errorMessage } from '#/lib/http-client'
import {
  consumePaymentLinkAutoPay,
  schedulePaymentLinkAutoPay,
} from '#/lib/payment-link'
import { paymentLinkQuery } from '#/lib/queries'
import { queryClient } from '#/lib/query-client'
import { copyWithToast } from '#/stores/actions'
import { isSignedIn, useSessionStore } from '#/stores/session-store'
import type { PaymentLink } from '#/types/api'
import type { AssetSymbol } from '#/types/wallet'

const formatNetwork = (network: string): string =>
  network ? network[0].toUpperCase() + network.slice(1) : 'Fiber'

const COPY_FEEDBACK_MS = 2_000

/** Countdown badge that shifts tone as expiry approaches. */
const ExpiryBadge = ({
  expiresAtMs,
  now,
}: {
  readonly expiresAtMs: number
  readonly now: number
}) => {
  const remainingMs = Math.max(0, expiresAtMs - now)
  const urgent = remainingMs <= MINUTE
  const warning = !urgent && remainingMs <= 5 * MINUTE

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[13px] font-semibold tabular-nums',
        urgent
          ? 'border-rd/35 bg-rds text-rd'
          : warning
            ? 'border-ac/35 bg-acs text-ac'
            : 'border-ln2 bg-s2 text-tx',
      )}
      aria-live="off"
    >
      <Icon
        name="clock"
        className={cn(
          'size-3.5',
          urgent ? 'text-rd' : warning ? 'text-ac' : 'text-mu',
        )}
      />
      <span>{expiryCountdown(expiresAtMs, now)}</span>
    </span>
  )
}

/** Crisp white QR container with token emblem centered inside. */
const CheckoutQr = ({
  invoice,
  qrData,
  asset,
}: {
  readonly invoice: string
  readonly qrData: string | null
  readonly asset: AssetSymbol
}) => (
  <div className="relative mx-auto w-[min(236px,68vw)] rounded-[24px] bg-white p-4 shadow-[0_0_0_6px_var(--color-acs),0_20px_50px_rgba(0,0,0,.45)]">
    {invoice ? (
      <QrCode value={invoice} />
    ) : qrData ? (
      <img
        src={qrData}
        alt="QR code for the Fiber invoice"
        className="block h-auto w-full"
      />
    ) : null}
    <span className="pointer-events-none absolute top-1/2 left-1/2 size-12 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white p-1 shadow-[0_2px_10px_rgba(0,0,0,.18)]">
      <AssetIcon asset={asset} className="size-full" />
    </span>
  </div>
)

/** Truncated Fiber invoice box with instant copy feedback. */
const InvoiceCopyBox = ({ invoice }: { readonly invoice: string }) => {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(timerRef.current), [])

  const onCopy = () => {
    void copyWithToast(invoice)
    setCopied(true)
    clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => setCopied(false), COPY_FEEDBACK_MS)
  }

  return (
    <div className="mt-5">
      <div className="mb-1.5 flex items-center justify-between text-[12px] font-semibold tracking-[.02em] text-mu">
        <span>Fiber invoice</span>
        <span className="text-mu2">Bolt / Fiber format</span>
      </div>
      <div className="flex items-center gap-2 rounded-[14px] border border-ln2 bg-s1 py-1.5 pr-1.5 pl-3.5 [transition:border-color_.15s] hover:border-ac/50">
        <code
          title={invoice}
          className="flex-1 truncate text-[13px] font-medium text-tx/90"
        >
          {shorten(invoice, 16, 12)}
        </code>
        <button
          type="button"
          onClick={onCopy}
          aria-label="Copy Fiber invoice"
          className={cn(
            'flex min-h-[40px] flex-none items-center gap-1.5 rounded-[10px] px-3.5 text-[13px] font-bold [transition:background_.15s,color_.15s]',
            copied
              ? 'bg-gns text-gn'
              : 'bg-s3 text-tx hover:bg-ac hover:text-aci',
          )}
        >
          <Icon name={copied ? 'check' : 'copy'} className="size-4" />
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  )
}

type OpenCheckoutProps = {
  readonly link: PaymentLink
  readonly expiresAtMs: number
  readonly now: number
  readonly signedIn: boolean
  readonly onPayWithPila: () => void
}

/** Active payable Fiber checkout split card. */
const OpenCheckoutCard = ({
  link,
  expiresAtMs,
  now,
  signedIn,
  onPayWithPila,
}: OpenCheckoutProps) => {
  const rates = useRates()
  const asset = fromApiAsset(link.asset)
  const amountNum = toNumber(link.amount)
  const usdPrice = rates?.prices[asset] ?? null
  const usdEstimate =
    amountNum != null && usdPrice != null ? usd(amountNum * usdPrice) : null
  const networkLabel = formatNetwork(link.network)
  const invoice = link.invoice ?? ''

  return (
    <div className="animate-fade-up overflow-hidden rounded-[28px] border border-ln bg-s1 shadow-[0_32px_100px_rgba(0,0,0,.55)]">
      <div className="grid dt:grid-cols-[minmax(0,1fr)_minmax(0,1.02fr)]">
        {/* Left column: Payment summary & Pay with Pila */}
        <section className="flex flex-col justify-between p-6 dt:p-9">
          <div>
            {/* Status + live countdown */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <span className="inline-flex items-center gap-2 rounded-full bg-acs px-3 py-1 text-[13px] font-semibold text-ac">
                <PulseDot size="sm" />
                Awaiting payment
              </span>
              <ExpiryBadge expiresAtMs={expiresAtMs} now={now} />
            </div>

            {/* Hero amount & token */}
            <div className="mt-7">
              <p className="text-[13px] font-semibold tracking-[.03em] text-mu uppercase">
                Amount due
              </p>
              <div className="mt-2.5 flex items-center gap-3.5">
                <AssetIcon asset={asset} className="size-12" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <h1 className="text-[34px] leading-none font-bold tracking-[-.035em] tabular-nums dt:text-[40px]">
                      {amountNum != null
                        ? formatAsset(amountNum, asset)
                        : link.amount}
                    </h1>
                    <span className="text-[20px] font-bold tracking-[-.02em] text-ac">
                      {asset}
                    </span>
                  </div>
                  <p className="mt-1.5 flex flex-wrap items-center gap-2 text-[14px] text-mu">
                    <span>{link.assetName || ASSETS[asset].full}</span>
                    {usdEstimate ? (
                      <>
                        <span className="text-ln2">·</span>
                        <span className="font-medium text-tx/80">
                          ≈ {usdEstimate}
                        </span>
                      </>
                    ) : null}
                  </p>
                </div>
              </div>
            </div>

            {/* Payment details */}
            <SummaryList
              rows={[
                [
                  'Network',
                  <span
                    key="net"
                    className="inline-flex items-center gap-1.5 text-tx"
                  >
                    <Icon name="bolt" className="size-3.5 text-ac" />
                    Fiber Network ({networkLabel})
                  </span>,
                ],
                [
                  'Token',
                  <span key="tok" className="inline-flex items-center gap-1.5">
                    <AssetIcon asset={asset} className="size-4" />
                    {asset}
                  </span>,
                ],
                [
                  'Expires at',
                  Number.isNaN(expiresAtMs) ? '—' : formatTime(expiresAtMs),
                ],
                [
                  'Settlement',
                  <span key="settle" className="text-gn">
                    Instant
                  </span>,
                ],
              ]}
            />
          </div>

          {/* Primary CTA: Pay with Pila */}
          <div className="mt-7 border-t border-ln pt-6">
            <Button wide onClick={onPayWithPila} disabled={!invoice}>
              <Icon name="wallet" className="size-[18px]" />
              <span>
                {signedIn ? 'Pay with Pila' : 'Log in to pay with Pila'}
              </span>
              <Icon name="arrow" className="size-[18px]" />
            </Button>
            <p className="mt-2.5 text-center text-[13px] text-mu">
              {signedIn
                ? 'Review and pay right here using your Pila wallet balance.'
                : 'Have a Pila account? Log in to pay directly on this page.'}
            </p>
          </div>
        </section>

        {/* Right column: Scan QR or copy Fiber invoice from any Fiber wallet */}
        <section className="flex flex-col justify-between border-t border-ln bg-s2/75 p-6 dt:border-t-0 dt:border-l dt:p-9">
          <div>
            <div className="text-center">
              <h2 className="text-[17px] font-bold tracking-[-.015em]">
                Pay with any Fiber wallet
              </h2>
              <p className="mt-1 text-[13px] text-mu">
                Scan the QR code or copy the Fiber invoice below
              </p>
            </div>

            <div className="my-6">
              <CheckoutQr
                invoice={invoice}
                qrData={link.qrData}
                asset={asset}
              />
            </div>

            {invoice ? <InvoiceCopyBox invoice={invoice} /> : null}
          </div>

          <div className="mt-5 flex items-center gap-3 rounded-2xl border border-ln bg-s1/80 px-4 py-3">
            <PulseDot size="sm" />
            <div className="min-w-0 text-[13px]">
              <b className="block font-semibold text-tx">
                Listening on Fiber {networkLabel}
              </b>
              <span className="block text-mu">
                This page updates automatically once{' '}
                {amountNum != null
                  ? assetAmount(amountNum, asset)
                  : `${link.amount} ${asset}`}{' '}
                arrives.
              </span>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}

/** Public Fiber Network checkout page for `/payment/:shortId`. */
export const PaymentLinkPage = ({ shortId }: { readonly shortId: string }) => {
  useLiveTicker()
  const navigate = useNavigate()
  const signedIn = useSessionStore((s) => s.token !== null) || isSignedIn()
  const query = useQuery(paymentLinkQuery(shortId))
  const [now, setNow] = useState(Date.now)
  const [payInvoice, setPayInvoice] = useState<string | null>(null)
  const expiredRefetchedRef = useRef(false)

  const link = query.data
  const expiresAtMs = link ? Date.parse(link.expiresAt) : Number.NaN
  const isLocallyExpired =
    link?.status === 'open' && !Number.isNaN(expiresAtMs) && expiresAtMs <= now
  const effectiveStatus = isLocallyExpired ? 'expired' : link?.status

  // Tick every second while the invoice is open so the countdown stays live.
  useEffect(() => {
    if (effectiveStatus !== 'open') return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 1_000)
    return () => clearInterval(id)
  }, [effectiveStatus])

  // Sync with the server once when the local countdown crosses zero.
  useEffect(() => {
    expiredRefetchedRef.current = false
    setPayInvoice(null)
  }, [shortId])

  useEffect(() => {
    if (!isLocallyExpired || expiredRefetchedRef.current) return
    expiredRefetchedRef.current = true
    void query.refetch()
  }, [isLocallyExpired, query])

  // If the user just logged in to pay this link, open the in-page Pila payment drawer.
  useEffect(() => {
    if (!link) return
    if (effectiveStatus !== 'open') {
      consumePaymentLinkAutoPay(shortId)
      return
    }
    if (!signedIn || !link.invoice) return
    if (consumePaymentLinkAutoPay(shortId)) {
      setPayInvoice(link.invoice)
    }
  }, [effectiveStatus, link, shortId, signedIn])

  const handlePayWithPila = () => {
    if (!link?.invoice || effectiveStatus !== 'open') return
    if (isSignedIn()) {
      setPayInvoice(link.invoice)
      return
    }
    schedulePaymentLinkAutoPay(shortId)
    void navigate({
      to: '/login',
      search: { redirect: `/payment/${shortId}` },
    })
  }

  const handlePaymentSettled = useCallback(() => {
    void queryClient.invalidateQueries({
      queryKey: paymentLinkQuery(shortId).queryKey,
    })
  }, [shortId])

  const pageTitle = (() => {
    if (!link) return 'Payment · Pila'
    const asset = fromApiAsset(link.asset)
    const amountNum = toNumber(link.amount)
    const label =
      amountNum != null
        ? assetAmount(amountNum, asset)
        : `${link.amount} ${asset}`
    if (effectiveStatus === 'paid') return `Paid ${label} · Pila`
    if (effectiveStatus === 'expired') return `Expired · Pila`
    return `Pay ${label} · Pila`
  })()

  const glowClass =
    effectiveStatus === 'paid'
      ? 'bg-[radial-gradient(closest-side,rgba(61,214,140,.18),transparent)]'
      : effectiveStatus === 'expired'
        ? 'bg-[radial-gradient(closest-side,rgba(255,93,85,.14),transparent)]'
        : 'bg-[radial-gradient(closest-side,rgba(245,151,58,.18),transparent)]'

  const networkBadge = link
    ? `Fiber · ${formatNetwork(link.network)}`
    : 'Fiber Network'

  const isNotFound =
    query.error instanceof ApiError && query.error.status === 404

  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-clip bg-bg">
      <title>{pageTitle}</title>

      {/* Atmospheric glow matching Pila's dark checkout aesthetic */}
      <div
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute -top-44 left-1/2 h-[420px] w-[min(920px,140vw)] -translate-x-1/2 [transition:background_.4s]',
          glowClass,
        )}
      />

      {/* Top navigation bar */}
      <header className="relative mx-auto flex w-full max-w-[920px] items-center justify-between gap-3 px-4 pt-[max(20px,env(safe-area-inset-top))] pb-4 dt:px-6 dt:pt-8">
        <Link
          to={signedIn ? '/app' : '/login'}
          className="inline-flex items-center gap-2.5 text-tx no-underline"
        >
          <PilaMark className="size-8" />
          <span className="text-[20px] font-bold tracking-[-.02em]">Pila</span>
          {/* <span className="rounded-full border border-ln2 bg-s2 px-2.5 py-0.5 text-[11px] font-semibold tracking-[.04em] text-mu uppercase">
            Checkout
          </span> */}
        </Link>

        <div className="flex items-center gap-2">
          <span className="hidden items-center gap-1.5 rounded-full border border-ln bg-s1 px-3 py-1.5 text-[12px] font-semibold text-mu sm:inline-flex">
            <Icon name="bolt" className="size-3.5 text-ac" />
            {networkBadge}
          </span>
          <Link
            to={signedIn ? '/app' : '/login'}
            search={signedIn ? undefined : { redirect: `/payment/${shortId}` }}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-ln2 bg-s2 px-3.5 text-[13px] font-semibold text-tx no-underline [transition:background_.15s] hover:bg-s3"
          >
            <Icon name="wallet" className="size-3.5 text-ac" />
            {signedIn ? 'Wallet' : 'Log in'}
          </Link>
        </div>
      </header>

      {/* Main checkout content */}
      <main className="relative mx-auto flex w-full max-w-[920px] flex-1 flex-col justify-center px-4 py-4 dt:px-6 dt:py-6">
        {query.isPending ? (
          <PaymentLinkSkeleton />
        ) : query.isError || !link ? (
          <PaymentLinkErrorState
            notFound={isNotFound}
            message={errorMessage(query.error)}
            signedIn={signedIn}
            onRetry={() => void query.refetch()}
          />
        ) : effectiveStatus === 'open' ? (
          <OpenCheckoutCard
            link={link}
            expiresAtMs={expiresAtMs}
            now={now}
            signedIn={signedIn}
            onPayWithPila={handlePayWithPila}
          />
        ) : (
          <PaymentLinkTerminalState
            link={link}
            status={effectiveStatus ?? 'expired'}
            signedIn={signedIn}
          />
        )}
      </main>

      {/* Subtle footer */}
      <footer className="relative mx-auto flex w-full max-w-[920px] items-center justify-center gap-1.5 px-4 pt-4 pb-[max(20px,env(safe-area-inset-bottom))] text-center text-[12px] text-mu2 dt:pb-8">
        <Icon name="lock" className="size-3.5" />
        <span>Powered by Pila · Instant payments</span>
      </footer>

      {/* In-page Pila payment drawer: stays on /payment/:shortId until closed */}
      <PilaPaySheet
        open={payInvoice !== null}
        invoice={payInvoice ?? ''}
        linkStatus={effectiveStatus ?? 'open'}
        onClose={() => setPayInvoice(null)}
        onPaymentSettled={handlePaymentSettled}
      />
    </div>
  )
}
