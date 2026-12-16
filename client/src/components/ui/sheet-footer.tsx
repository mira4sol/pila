import type { ReactNode } from 'react'
import { Button } from '#/components/ui/button'
import { Spinner } from '#/components/ui/spinner'

type SheetFooterProps = {
  readonly onClick: () => void
  readonly disabled?: boolean
  /** Shows a spinner and this label while working. */
  readonly busyLabel?: string
  readonly busy?: boolean
  readonly children: ReactNode
}

/** Sticky primary action at the bottom of a sheet view (`.foot`). */
export const SheetFooter = ({
  onClick,
  disabled = false,
  busy = false,
  busyLabel,
  children,
}: SheetFooterProps) => (
  <div className="sticky bottom-[calc(-24px-env(safe-area-inset-bottom))] mt-3.5 bg-[linear-gradient(rgba(18,19,23,0),var(--color-s1)_28%)] pt-[22px] pb-1">
    <Button
      wide
      onClick={onClick}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
    >
      {busy ? (
        <>
          <Spinner size="sm" />
          {busyLabel}
        </>
      ) : (
        children
      )}
    </Button>
  </div>
)
