import type { ReactNode } from 'react'
import { PANEL_CLASS } from '#/components/ui/card'
import { CopyChip } from '#/components/ui/copy-button'
import { Icon } from '#/components/ui/icon'
import { IconTile } from '#/components/ui/icon-tile'
import { PulseDot } from '#/components/ui/spinner'
import { cn } from '#/lib/cn'
import type { DestinationInfo } from '#/lib/withdraw'

type CodeBoxProps = {
  readonly value: string
  /** Wrap the full value (addresses) instead of truncating it (invoices). */
  readonly wrap?: boolean
  readonly onCopy?: () => void
}

/** Invoice or address with a Copy chip (`.inv`). */
export const CodeBox = ({ value, wrap = false, onCopy }: CodeBoxProps) => (
  <div className="mt-3.5 flex items-center gap-2 rounded-[14px] border border-ln bg-s2 py-1.5 pr-1.5 pl-3.5">
    <code
      className={cn(
        'flex-1 overflow-hidden text-[13px] text-ellipsis text-mu',
        wrap
          ? 'leading-[1.45] break-all whitespace-normal'
          : 'whitespace-nowrap',
      )}
    >
      {value}
    </code>
    <CopyChip value={value} onCopy={onCopy} />
  </div>
)

type WaitingCardProps = {
  readonly title: string
  readonly detail: ReactNode
}

/** "Waiting for payment" status panel (`.wait`). */
export const WaitingCard = ({ title, detail }: WaitingCardProps) => (
  <div
    className={cn(PANEL_CLASS, 'mt-3 flex items-center gap-3.5 px-4 py-3.5')}
  >
    <PulseDot />
    <span>
      <b className="block text-[14px]">{title}</b>
      <small className="text-[13px] text-mu">{detail}</small>
    </span>
  </div>
)

/** Divider row holding a "Simulate …" demo button (`.demo`). */
export const DemoBar = ({ children }: { readonly children: ReactNode }) => (
  <div className="mt-6 flex justify-center border-t border-ln pt-3.5">
    {children}
  </div>
)

/** Where a withdrawal is going (`.dest`). */
export const DestinationSummary = ({
  info,
}: {
  readonly info: DestinationInfo
}) => (
  <div className={cn(PANEL_CLASS, 'flex items-center gap-3 px-3.5 py-3')}>
    <IconTile icon={info.icon} size="sm" />
    <span>
      <small className="block truncate text-[13px] text-mu">{info.label}</small>
      <b className="block truncate font-semibold">{info.value}</b>
    </span>
  </div>
)

/** "The invoice sets the token" note with a lock (`.fixd`). */
export const LockedNote = ({ children }: { readonly children: string }) => (
  <p className="mt-2 flex items-center justify-center gap-1.5 text-[12px] text-mu">
    <Icon name="lock" className="size-[13px]" />
    {children}
  </p>
)
