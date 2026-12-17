import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { AssetIcon } from '#/components/assets/asset-icon'
import { LockedNote } from '#/components/sheet/parts/panels'
import { feeText } from '#/components/sheet/parts/withdraw-quote'
import { CheckingStatus, TxSteps } from '#/components/transactions/tx-steps'
import { Button, ButtonStack, LinkButton } from '#/components/ui/button'
import { PANEL_CLASS } from '#/components/ui/card'
import { Icon } from '#/components/ui/icon'
import { IconButton } from '#/components/ui/icon-button'
import { Spinner } from '#/components/ui/spinner'
import { SummaryList } from '#/components/ui/summary-list'
import { ErrorText } from '#/components/ui/typography'
import { useRates } from '#/hooks/use-rates'
import { transferToTx } from '#/lib/activity'
import { fromApiAsset, toNumber } from '#/lib/api-assets'
import { assetAmount, balancesOf } from '#/lib/assets'
import { cn } from '#/lib/cn'
import { shorten, usd } from '#/lib/format'
import {
  ApiError,
  errorMessage,
  idempotencyKey,
  settleIdempotencyKey,
} from '#/lib/http-client'
import {
  createTransfer,
  previewInvoice,
} from '#/lib/http_requests/transfers.request'
import { refreshMoney, transferQuery, walletTotalQuery } from '#/lib/queries'
import { queryClient } from '#/lib/query-client'
import { notify, verifyIdentity, viewTransaction } from '#/stores/actions'
import { useActivityStore } from '#/stores/activity-store'
import { useWalletStore } from '#/stores/wallet-store'
import type { DepositStatus, InvoicePreview, Transfer } from '#/types/api'
import type { AssetSymbol, Transaction } from '#/types/wallet'

const PAY_SCOPE = 'payment-link-pay'

type PreviewState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'ready'; readonly preview: InvoicePreview }

type PilaPaySheetProps = {
  readonly open: boolean
  readonly invoice: string
  readonly linkStatus: DepositStatus
  readonly onClose: () => void
  readonly onPaymentSettled: () => void
}

const balanceIssue = (
  amount: number | null,
  fee: number,
  asset: AssetSymbol,
  balance: number | undefined,
): string => {
  if (balance === undefined || amount == null) return ''
  if (amount > balance + 1e-12)
    return `This invoice asks for ${assetAmount(amount, asset)}, but you have ${assetAmount(balance, asset)}.`
  if (amount + fee > balance + 1e-12)
    return `This invoice needs ${assetAmount(amount, asset)} plus up to ${assetAmount(fee, asset)} in network fees, but you have ${assetAmount(balance, asset)}.`
  return ''
}

const ProgressRing = () => (
  <div
    className="relative mx-auto mt-3.5 mb-[18px] size-[120px]"
    role="img"
    aria-label="In progress"
  >
    <svg
      className="size-full animate-rot-slow"
      viewBox="0 0 120 120"
      aria-hidden="true"
    >
      <circle
        cx="60"
        cy="60"
        r="52"
        fill="none"
        stroke="var(--color-s3)"
        strokeWidth="8"
      />
      <circle
        cx="60"
        cy="60"
        r="52"
        fill="none"
        stroke="var(--color-ac)"
        strokeWidth="8"
        strokeLinecap="round"
        strokeDasharray="90 237"
      />
    </svg>
    <div className="absolute inset-0 grid place-items-center text-ac">
      <Icon name="up" className="size-[34px] animate-rot-slow" />
    </div>
  </div>
)

const ResultIcon = ({ ok }: { readonly ok: boolean }) => (
  <div
    className={cn(
      'mx-auto my-4 grid size-[92px] animate-pop place-items-center rounded-full',
      ok ? 'bg-gns text-gn' : 'bg-rds text-rd',
    )}
  >
    <Icon name={ok ? 'check' : 'x'} className="size-[42px]" strokeWidth={2.4} />
  </div>
)

/** Live transfer status & receipt rendered inside the checkout sheet until the user closes it. */
const TransferStatusStep = ({
  tx,
  failureReason,
  onDone,
  onRetry,
}: {
  readonly tx: Transaction
  readonly failureReason: string | null
  readonly onDone: () => void
  readonly onRetry: () => void
}) => {
  const amount = assetAmount(tx.amount ?? 0, tx.asset)

  if (tx.status === 'pending') {
    return (
      <div className="pt-1 text-center">
        <ProgressRing />
        <h3 className="m-0 text-[23px] tracking-[-.025em]">Paying invoice</h3>
        <p className="mt-1.5 text-[15px] text-mu">{amount}</p>
        <TxSteps tx={tx} />
        <CheckingStatus tx={tx} />
        <ButtonStack>
          <Button variant="secondary" wide onClick={onDone}>
            Close
          </Button>
        </ButtonStack>
      </div>
    )
  }

  if (tx.status === 'success') {
    return (
      <div className="pt-1 text-center">
        <ResultIcon ok />
        <h3 className="m-0 text-[23px] tracking-[-.025em]">Invoice paid</h3>
        <p className="mt-1.5 text-[15px] text-mu">{amount} sent</p>
        <TxSteps tx={tx} />
        <ButtonStack>
          <Button wide onClick={onDone}>
            Done
          </Button>
          <Button
            variant="ghost"
            wide
            onClick={() => {
              onDone()
              viewTransaction(tx.id)
            }}
          >
            View transaction
          </Button>
        </ButtonStack>
      </div>
    )
  }

  return (
    <div className="pt-1 text-center">
      <ResultIcon ok={false} />
      <h3 className="m-0 text-[23px] tracking-[-.025em]">Payment failed</h3>
      <p className="mt-1.5 text-[15px] text-mu">
        {failureReason ||
          `${assetAmount((tx.amount ?? 0) + tx.fee, tx.asset)} is back in your wallet.`}
      </p>
      <TxSteps tx={tx} />
      <ButtonStack>
        <Button wide onClick={onRetry}>
          Try again
        </Button>
        <Button variant="ghost" wide onClick={onDone}>
          Close
        </Button>
      </ButtonStack>
    </div>
  )
}

/**
 * In-page Pila payment drawer for `/payment/:shortId`.
 * Previews the invoice, checks balance, submits `POST /v1/transfers`, and tracks
 * live settlement right on the checkout page until the user closes it.
 */
export const PilaPaySheet = ({
  open,
  invoice,
  linkStatus,
  onClose,
  onPaymentSettled,
}: PilaPaySheetProps) => {
  const rates = useRates()
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const settledNotifiedRef = useRef<string | null>(null)
  const [previewAttempt, setPreviewAttempt] = useState(0)
  const [previewState, setPreviewState] = useState<PreviewState>({
    kind: 'idle',
  })
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<{
    readonly message: string
    readonly kycRequired: boolean
  } | null>(null)
  const [activeTransfer, setActiveTransfer] = useState<Transfer | null>(null)

  const walletQuery = useQuery({
    ...walletTotalQuery,
    enabled: open,
  })
  const storedBalances = useWalletStore((s) => s.balances)
  const balances = walletQuery.data
    ? balancesOf(walletQuery.data)
    : (storedBalances ?? undefined)

  const liveTransferQuery = useQuery({
    ...transferQuery(activeTransfer?.id ?? ''),
    enabled: open && activeTransfer !== null,
    initialData: activeTransfer ?? undefined,
  })
  const currentTransfer = liveTransferQuery.data ?? activeTransfer

  // Load invoice preview whenever the sheet opens or retries.
  useEffect(() => {
    if (!open || !invoice) return
    const controller = new AbortController()
    setPreviewState({ kind: 'loading' })
    setSubmitError(null)

    void previewInvoice(invoice, controller.signal)
      .then((preview) => {
        if (controller.signal.aborted) return
        setPreviewState({ kind: 'ready', preview })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setPreviewState({
          kind: 'error',
          message: errorMessage(
            error,
            'We couldn’t read this invoice just now.',
          ),
        })
      })

    return () => controller.abort()
  }, [open, invoice, previewAttempt])

  // Notify parent checkout page once the transfer settles so the page behind updates live.
  useEffect(() => {
    if (!currentTransfer || currentTransfer.status === 'pending') return
    if (settledNotifiedRef.current === currentTransfer.id) return
    settledNotifiedRef.current = currentTransfer.id
    void refreshMoney()
    if (currentTransfer.status === 'succeeded') onPaymentSettled()
  }, [currentTransfer, onPaymentSettled])

  // Escape closes the drawer.
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  // Move focus to close button when opening.
  useEffect(() => {
    if (!open) return
    const id = setTimeout(
      () => closeButtonRef.current?.focus({ preventScroll: true }),
      260,
    )
    return () => clearTimeout(id)
  }, [open])

  const handleClose = () => {
    if (submitting) return
    onClose()
    // Reset transient state after close if the transfer already finished or hadn't started.
    if (!currentTransfer || currentTransfer.status !== 'pending') {
      setActiveTransfer(null)
      setSubmitError(null)
    }
  }

  const preview = previewState.kind === 'ready' ? previewState.preview : null
  const asset: AssetSymbol | null = preview?.asset
    ? fromApiAsset(preview.asset)
    : null
  const amountNum = preview ? toNumber(preview.amount) : null
  const feeNum = preview ? (toNumber(preview.maxFee) ?? 0) : 0
  const assetBalance = asset ? balances?.[asset] : undefined

  const linkProblem =
    linkStatus === 'expired'
      ? 'This payment link has expired and can no longer be paid.'
      : linkStatus === 'paid'
        ? 'This payment link has already been paid.'
        : linkStatus === 'cancelled'
          ? 'This payment link was cancelled.'
          : ''

  const blockingProblem =
    linkProblem ||
    (preview && preview.asset === null
      ? (preview.problem ?? 'Pila does not support this token.')
      : '') ||
    preview?.problem ||
    (asset ? balanceIssue(amountNum, feeNum, asset, assetBalance) : '')

  const canConfirm =
    previewState.kind === 'ready' &&
    Boolean(preview?.asset) &&
    amountNum != null &&
    amountNum > 0 &&
    !blockingProblem &&
    !walletQuery.isPending &&
    !submitting

  const handleConfirm = async () => {
    if (!canConfirm || !preview?.asset) return
    const body = { asset: preview.asset, to: invoice.trim() }
    setSubmitting(true)
    setSubmitError(null)
    try {
      const transfer = await createTransfer(
        body,
        idempotencyKey(PAY_SCOPE, body),
      )
      settleIdempotencyKey(PAY_SCOPE)
      queryClient.setQueryData(transferQuery(transfer.id).queryKey, transfer)
      useActivityStore.getState().upsertTransfer(transfer, Date.now())
      settledNotifiedRef.current = null
      setActiveTransfer(transfer)
      void refreshMoney()
      if (transfer.status === 'succeeded') {
        settledNotifiedRef.current = transfer.id
        onPaymentSettled()
      }
    } catch (error) {
      settleIdempotencyKey(PAY_SCOPE, error)
      const kycRequired =
        error instanceof ApiError && error.code === 'KYC_REQUIRED'
      const message = kycRequired
        ? 'Verify your identity first to move money.'
        : errorMessage(error)
      setSubmitError({ message, kycRequired })
      notify(message)
    } finally {
      setSubmitting(false)
    }
  }

  const usdPrice = asset ? (rates?.prices[asset] ?? null) : null
  const usdEstimate =
    amountNum != null && usdPrice != null ? usd(amountNum * usdPrice) : null

  const activeTx = currentTransfer
    ? transferToTx(
        currentTransfer,
        liveTransferQuery.dataUpdatedAt || Date.now(),
      )
    : null

  const headerTitle = activeTx ? 'Pay with Pila' : 'Confirm Pila payment'

  return (
    <>
      <div
        onClick={handleClose}
        className={cn(
          'fixed inset-0 z-40 bg-[rgba(0,0,0,.62)] backdrop-blur-[2px] [transition:opacity_.25s]',
          open
            ? 'pointer-events-auto opacity-100'
            : 'pointer-events-none opacity-0',
        )}
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="pila-pay-sheet-title"
        aria-hidden={!open}
        className={cn(
          'fixed right-0 bottom-0 left-0 z-50 flex max-h-[92dvh] flex-col rounded-t-[26px] border border-ln bg-s1 shadow-[0_-20px_50px_rgba(0,0,0,.55)] [transition:transform_.34s_cubic-bezier(.2,.8,.2,1)]',
          'dt:top-3 dt:right-3 dt:bottom-3 dt:left-auto dt:max-h-none dt:w-[min(460px,calc(100vw-24px))] dt:rounded-[26px] dt:shadow-[-20px_0_60px_rgba(0,0,0,.55)]',
          open
            ? '[transform:none]'
            : '[transform:translateY(105%)] dt:[transform:translateX(110%)]',
        )}
      >
        <div className="mx-auto mt-2.5 mb-0 h-[5px] w-10 flex-none rounded-[5px] bg-ln2 dt:hidden" />
        <header className="flex flex-none items-center gap-2 px-3 py-1.5 dt:px-4 dt:pt-4 dt:pb-2">
          <span className="size-10 flex-none" aria-hidden="true" />
          <h2
            id="pila-pay-sheet-title"
            className="flex-1 text-center text-[17px]"
          >
            {headerTitle}
          </h2>
          <IconButton
            ref={closeButtonRef}
            icon="x"
            label="Close"
            onClick={handleClose}
            disabled={submitting}
          />
        </header>

        <div className="overflow-auto overscroll-contain px-5 pt-1 pb-[calc(24px+env(safe-area-inset-bottom))]">
          {activeTx ? (
            <div key={activeTx.status} className="animate-fade-up">
              <TransferStatusStep
                tx={activeTx}
                failureReason={currentTransfer?.failureReason ?? null}
                onDone={handleClose}
                onRetry={() => {
                  setActiveTransfer(null)
                  setSubmitError(null)
                  setPreviewAttempt((n) => n + 1)
                }}
              />
            </div>
          ) : previewState.kind === 'loading' ||
            previewState.kind === 'idle' ? (
            <div
              role="status"
              className={cn(
                PANEL_CLASS,
                'mt-4 flex flex-col items-center gap-3 px-5 py-10 text-center text-[14px] text-mu',
              )}
            >
              <Spinner size="lg" className="text-ac" />
              <span>Reading Fiber invoice and checking your Pila balance…</span>
            </div>
          ) : previewState.kind === 'error' ? (
            <div role="alert" className="mt-4 text-center">
              <div className="rounded-2xl border border-rd bg-[rgba(255,93,85,.06)] px-4 py-5 text-[14px] text-rd">
                {previewState.message}
              </div>
              <ButtonStack>
                <Button wide onClick={() => setPreviewAttempt((n) => n + 1)}>
                  Try again
                </Button>
                <Button variant="ghost" wide onClick={handleClose}>
                  Close
                </Button>
              </ButtonStack>
            </div>
          ) : asset && preview ? (
            <div className="animate-fade-up">
              <div className="pt-2 pb-1 text-center">
                <AssetIcon asset={asset} className="mx-auto size-[52px]" />
                <div className="mt-2.5 text-[36px] leading-[1.1] font-bold tracking-[-.035em] tabular-nums">
                  {amountNum != null
                    ? assetAmount(amountNum, asset)
                    : `${preview.amount ?? ''} ${asset}`}
                </div>
                {usdEstimate ? (
                  <div className="mt-1 text-mu">≈ {usdEstimate}</div>
                ) : null}
                <LockedNote>Amount and token set by the invoice</LockedNote>
              </div>

              {/* Pila wallet balance bar */}
              <div
                className={cn(
                  PANEL_CLASS,
                  'mt-4 flex items-center justify-between gap-3 px-4 py-3 text-[14px]',
                )}
              >
                <span className="inline-flex items-center gap-2 text-mu">
                  <Icon name="wallet" className="size-4 text-ac" />
                  Your Pila balance
                </span>
                <b className="font-semibold tabular-nums">
                  {walletQuery.isPending ? (
                    <Spinner size="xs" className="text-mu" />
                  ) : assetBalance !== undefined ? (
                    assetAmount(assetBalance, asset)
                  ) : (
                    '—'
                  )}
                </b>
              </div>

              <SummaryList
                rows={[
                  [
                    'To',
                    <span key="inv" className="font-mono text-[13px]">
                      {shorten(invoice.trim(), 12, 6)}
                    </span>,
                  ],
                  ['For', preview.description || 'Fiber payment'],
                  preview.payeePubkey
                    ? [
                        'Pays node',
                        <span key="node" className="font-mono text-[13px]">
                          {shorten(preview.payeePubkey, 8, 6)}
                        </span>,
                      ]
                    : null,
                  [
                    'Fee',
                    preview.internal ? (
                      <span key="fee" className="text-gn">
                        Free (Pila internal)
                      </span>
                    ) : (
                      feeText(feeNum, asset)
                    ),
                  ],
                  ['Arrives', 'Instantly'],
                  amountNum != null
                    ? [
                        'Total from wallet',
                        assetAmount(amountNum + feeNum, asset),
                      ]
                    : null,
                ]}
              />

              {blockingProblem ? (
                <ErrorText className="mx-0.5 mt-3 mb-0">
                  {blockingProblem}
                </ErrorText>
              ) : null}

              {submitError ? (
                <div
                  role="alert"
                  className="mt-3 flex items-center justify-between gap-3 rounded-2xl border border-rd bg-[rgba(255,93,85,.08)] px-4 py-3 text-[13px] text-rd"
                >
                  <span>{submitError.message}</span>
                  {submitError.kycRequired ? (
                    <LinkButton
                      className="m-0 flex-none"
                      onClick={() => void verifyIdentity()}
                    >
                      Verify
                    </LinkButton>
                  ) : null}
                </div>
              ) : null}

              <ButtonStack className="mt-5">
                <Button
                  wide
                  disabled={!canConfirm}
                  aria-busy={submitting || undefined}
                  onClick={() => void handleConfirm()}
                >
                  {submitting ? (
                    <>
                      <Spinner size="sm" />
                      Sending…
                    </>
                  ) : (
                    'Confirm and pay'
                  )}
                </Button>
                <Button
                  variant="ghost"
                  wide
                  disabled={submitting}
                  onClick={handleClose}
                >
                  Cancel
                </Button>
              </ButtonStack>
            </div>
          ) : (
            <div className="mt-4 text-center">
              <ErrorText className="m-0">
                {blockingProblem || 'This invoice cannot be paid with Pila.'}
              </ErrorText>
              <ButtonStack>
                <Button variant="secondary" wide onClick={handleClose}>
                  Close
                </Button>
              </ButtonStack>
            </div>
          )}
        </div>
      </section>
    </>
  )
}
