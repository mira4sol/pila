import type { ReactNode } from 'react'
import { cn } from '#/lib/cn'

export type SummaryRow = readonly [label: string, value: ReactNode]

type SummaryListProps = {
  /** Falsy entries are skipped, so rows can be conditional. */
  readonly rows: readonly (SummaryRow | null | false)[]
  /** Borderless and tighter, for use inside another panel. */
  readonly plain?: boolean
}

export const SummaryList = ({ rows, plain = false }: SummaryListProps) => (
  <div
    className={plain ? 'mt-3' : 'mt-4 rounded-2xl border border-ln px-4 py-0.5'}
  >
    {rows.filter(Boolean).map((row) => {
      if (!row) return null
      const [label, value] = row
      return (
        <div
          key={label}
          className={cn(
            // Like the original `.sum span`: every span, values included, is muted.
            'flex justify-between gap-3.5 text-[14px] not-first:border-t not-first:border-ln [&_span]:flex-none [&_span]:text-mu',
            plain ? 'py-[9px]' : 'py-3',
          )}
        >
          <span>{label}</span>
          <b className="text-right font-semibold wrap-anywhere">{value}</b>
        </div>
      )
    })}
  </div>
)
