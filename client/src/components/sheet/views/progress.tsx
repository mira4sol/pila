import { CheckingStatus, TxSteps } from '#/components/transactions/tx-steps'
import { Button, ButtonStack } from '#/components/ui/button'
import { Icon } from '#/components/ui/icon'
import { Note } from '#/components/ui/typography'
import { assetAmount } from '#/lib/assets'
import { cn } from '#/lib/cn'
import { ngn, usd } from '#/lib/format'
import { isIncoming, txDirectionIcon } from '#/lib/transactions'
import { retryTransaction, viewTransaction } from '#/stores/actions'
import { useUiStore } from '#/stores/ui-store'
import type { Transaction, TxKind } from '#/types/wallet'

const PENDING_TITLES: Partial<Record<TxKind, string>> = {
  bank: 'Withdrawing to bank',
  dep: 'Receiving payment',
  dl1: 'Confirming on chain',
  user: 'Sending',
  inv: 'Paying invoice',
  l1: 'Sending on chain',
}

const SUCCESS_TITLES: Partial<Record<TxKind, string>> = {
  bank: 'Withdrawal complete',
  dep: 'Deposit received',
  dl1: 'Deposit received',
  user: 'Sent',
  inv: 'Invoice paid',
  l1: 'Confirmed on chain',
}

const ProgressRing = ({ tx }: { readonly tx: Transaction }) => (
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
      {/* The original's `.spinr svg` rule spins this icon with the ring. */}
      <Icon
        name={txDirectionIcon(tx)}
        className="size-[34px] animate-rot-slow"
      />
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

const Title = ({ children }: { readonly children: string | undefined }) => (
  <h3 className="m-0 text-[23px] tracking-[-.025em]">{children}</h3>
)

const Detail = ({ children }: { readonly children: string }) => (
  <p className="mt-1.5 text-[15px] text-mu">{children}</p>
)

const successDetail = (tx: Transaction, amount: string): string => {
  if (isIncoming(tx)) return `${amount} added to your wallet`
  if (tx.payout) {
    const received =
      tx.payout.country === 'NG'
        ? ngn(tx.payout.receive)
        : usd(tx.payout.receive)
    return `${amount} ${received} paid to ${tx.payout.name}`
  }
  return `${amount} sent`
}

const failureDetail = (tx: Transaction): string => {
  if (!isIncoming(tx))
    return `${assetAmount((tx.amount ?? 0) + tx.fee, tx.asset)} is back in your wallet.`
  return tx.kind === 'dl1'
    ? 'Nothing was added to your wallet.'
    : 'Nothing was added. You can try a new invoice.'
}

/** Live progress, then the result, of a payment just made. */
export const ProgressView = ({ tx }: { readonly tx: Transaction }) => {
  const closeSheet = useUiStore((s) => s.closeSheet)
  const amount = assetAmount(tx.amount ?? 0, tx.asset)
  const incoming = isIncoming(tx)

  if (tx.status === 'pending') {
    const to = incoming
      ? 'into your wallet'
      : tx.payout
        ? `to ${tx.payout.name}`
        : ''
    return (
      <div className="pt-1 text-center">
        <ProgressRing tx={tx} />
        <Title>{PENDING_TITLES[tx.kind]}</Title>
        <Detail>{`${amount} ${to}`}</Detail>
        <TxSteps tx={tx} />
        <CheckingStatus tx={tx} />
        {tx.kind === 'bank' ? (
          <>
            <Note>
              Bank payouts can take a little while. You can close this and keep
              an eye on it in Recent or on the Transactions page.
            </Note>
            <ButtonStack>
              <Button variant="secondary" wide onClick={closeSheet}>
                Close and track in Recent
              </Button>
            </ButtonStack>
          </>
        ) : null}
      </div>
    )
  }

  if (tx.status === 'success')
    return (
      <div className="pt-1 text-center">
        <ResultIcon ok />
        <Title>{SUCCESS_TITLES[tx.kind]}</Title>
        <Detail>{successDetail(tx, amount)}</Detail>
        <TxSteps tx={tx} />
        <ButtonStack>
          <Button wide onClick={closeSheet}>
            Done
          </Button>
          <Button variant="ghost" wide onClick={() => viewTransaction(tx.id)}>
            View transaction
          </Button>
        </ButtonStack>
      </div>
    )

  return (
    <div className="pt-1 text-center">
      <ResultIcon ok={false} />
      <Title>
        {incoming
          ? 'Payment did not arrive'
          : tx.kind === 'bank'
            ? 'Withdrawal failed'
            : 'Payment failed'}
      </Title>
      <Detail>{failureDetail(tx)}</Detail>
      <TxSteps tx={tx} />
      <ButtonStack>
        <Button wide onClick={() => retryTransaction(tx.kind)}>
          Try again
        </Button>
        <Button variant="ghost" wide onClick={closeSheet}>
          Close
        </Button>
      </ButtonStack>
    </div>
  )
}
