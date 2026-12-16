import type { MouseEvent } from 'react'
import { Icon } from '#/components/ui/icon'
import { copyWithToast } from '#/stores/actions'

type CopyProps = {
  readonly value: string
  /** Runs instead of the default copy (e.g. to record an invoice first). */
  readonly onCopy?: () => void
}

const handleCopy =
  ({ value, onCopy }: CopyProps) =>
  (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    if (onCopy) onCopy()
    else void copyWithToast(value)
  }

/** Tiny icon-only copy button next to a reference (`.cp`). */
export const CopyIconButton = (
  props: CopyProps & { readonly label?: string },
) => (
  <button
    type="button"
    aria-label={props.label ?? 'Copy reference'}
    onClick={handleCopy(props)}
    className="-my-1.5 -mr-1.5 inline-grid size-[30px] place-items-center rounded-lg text-mu2 hover:bg-s3 hover:text-tx"
  >
    <Icon name="copy" className="size-3.5" />
  </button>
)

/** "Copy" chip at the end of an invoice or address box (`.cpb`). */
export const CopyChip = (props: CopyProps) => (
  <button
    type="button"
    onClick={handleCopy(props)}
    className="flex min-h-[42px] flex-none items-center gap-1.5 rounded-[10px] bg-s3 px-3.5 text-[14px] font-semibold"
  >
    <Icon name="copy" className="size-4" />
    Copy
  </button>
)
