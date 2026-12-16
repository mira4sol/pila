import { Icon } from '#/components/ui/icon'
import { Pill } from '#/components/ui/pill'
import { BlinkDot, Spinner } from '#/components/ui/spinner'
import { cn } from '#/lib/cn'
import { formatDateTime, minutesLeft } from '#/lib/format'
import { isIncoming, txDirectionIcon } from '#/lib/transactions'
import { useNow } from '#/stores/clock-store'
import type { Transaction } from '#/types/wallet'

const badgeColor = (t: Transaction): string => {
  if (t.status === 'failed') return 'text-rd'
  if (t.status === 'expired') return 'text-mu2'
  if (t.status === 'open') return 'text-bl'
  if (t.status === 'pending') return 'text-ac'
  return isIncoming(t) ? 'text-gn' : 'text-mu'
}

const BADGE_SIZES = { md: 'size-5', lg: 'size-6' } as const

/** Small round direction badge on a token icon (`.badge`). */
export const TxBadge = ({
  tx,
  size = 'md',
}: {
  readonly tx: Transaction
  readonly size?: keyof typeof BADGE_SIZES
}) => (
  <span
    className={cn(
      'absolute -right-1 -bottom-1 grid place-items-center rounded-full border-2 border-s1 bg-s3',
      BADGE_SIZES[size],
      badgeColor(tx),
    )}
  >
    <Icon
      name={txDirectionIcon(tx)}
      className="size-[11px]"
      strokeWidth={2.6}
    />
  </span>
)

/** Coloured status pill (`.pill.ps-*`). */
export const TxStatusPill = ({
  tx,
  className,
}: {
  readonly tx: Transaction
  readonly className?: string
}) => {
  switch (tx.status) {
    case 'success':
      return (
        <Pill tone="success" className={className}>
          Completed
        </Pill>
      )
    case 'pending':
      return (
        <Pill tone="pending" className={className}>
          <Spinner />
          In progress
        </Pill>
      )
    case 'open':
      return (
        <Pill tone="info" className={className}>
          <BlinkDot />
          Awaiting payment
        </Pill>
      )
    case 'failed':
      return (
        <Pill tone="danger" className={className}>
          Failed
        </Pill>
      )
    case 'expired':
      return (
        <Pill tone="muted" className={className}>
          Expired
        </Pill>
      )
  }
}

const STATUS_TEXT = 'inline-flex items-center gap-1.5 font-semibold'

/** One-line status under a transaction title (`stLine`). */
export const TxStatusLine = ({ tx }: { readonly tx: Transaction }) => {
  const now = useNow()
  switch (tx.status) {
    case 'pending':
      return (
        <span className={cn(STATUS_TEXT, 'text-ac')}>
          <Spinner />
          <span>{tx.stages[tx.stage]}</span>
        </span>
      )
    case 'open':
      return (
        <>
          <span className={cn(STATUS_TEXT, 'text-bl')}>
            <BlinkDot />
            Awaiting payment
          </span>
          {' · '}
          <span>expires in {minutesLeft(tx.expiresAt ?? now, now)}</span>
        </>
      )
    case 'failed':
      return (
        <>
          <span className={cn(STATUS_TEXT, 'text-rd')}>
            <Icon name="x" className="size-3" strokeWidth={2.8} />
            Failed
          </span>
          {` · ${formatDateTime(tx.ts)}`}
        </>
      )
    case 'expired':
      return (
        <>
          <span className={cn(STATUS_TEXT, 'text-mu')}>
            <Icon name="clock" className="size-3" strokeWidth={2.8} />
            Expired
          </span>
          {` · ${formatDateTime(tx.ts)}`}
        </>
      )
    case 'success':
      return <>{formatDateTime(tx.ts)}</>
  }
}
