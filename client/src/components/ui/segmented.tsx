import type { ReactNode } from 'react'
import { cn } from '#/lib/cn'

export type SegmentOption<T extends string> = {
  readonly value: T
  readonly label: ReactNode
  /** Second line under the label (makes the control taller). */
  readonly caption?: string
  readonly disabled?: boolean
}

type SegmentedProps<T extends string> = {
  readonly label: string
  readonly options: readonly SegmentOption<T>[]
  readonly value: T
  readonly onChange: (value: T) => void
  readonly disabled?: boolean
  readonly className?: string
}

/** Two-up segmented radio group (`.seg`). */
export const Segmented = <T extends string>({
  label,
  options,
  value,
  onChange,
  disabled = false,
  className,
}: SegmentedProps<T>) => (
  <div
    role="radiogroup"
    aria-label={label}
    className={cn(
      'grid grid-cols-2 gap-1 rounded-2xl border border-ln bg-s2 p-1',
      className,
    )}
  >
    {options.map((option) => {
      const selected = option.value === value
      const off = disabled || option.disabled
      return (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={selected}
          aria-disabled={option.disabled || undefined}
          disabled={off}
          onClick={() => onChange(option.value)}
          className={cn(
            'rounded-xl text-center text-[14px] font-semibold disabled:cursor-not-allowed disabled:opacity-45',
            option.caption ? 'min-h-14 leading-[1.2]' : 'min-h-11',
            selected
              ? 'bg-s3 text-tx shadow-[inset_0_0_0_1px_var(--color-ln2)]'
              : 'text-mu',
          )}
        >
          {option.label}
          {option.caption ? (
            <small className="mt-0.5 block text-[12px] font-medium text-mu2">
              {option.caption}
            </small>
          ) : null}
        </button>
      )
    })}
  </div>
)
