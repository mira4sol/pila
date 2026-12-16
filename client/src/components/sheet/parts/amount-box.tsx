import type { ComponentProps, ReactNode } from 'react'
import { cn } from '#/lib/cn'

const SIZES = {
  lg: { box: 'py-2.5 pr-2.5 pl-[18px]', input: 'min-h-[52px] text-[32px]' },
  sm: { box: 'px-4 py-1.5', input: 'min-h-11 text-[20px]' },
} as const

type AmountBoxProps = Omit<ComponentProps<'input'>, 'size'> & {
  readonly size?: keyof typeof SIZES
  readonly invalid?: boolean
  /** Token picker, token badge or suffix shown after the input. */
  readonly trailing: ReactNode
}

/** Large amount input with a token on the right (`.amtbox`). */
export const AmountBox = ({
  size = 'lg',
  invalid = false,
  trailing,
  ...inputProps
}: AmountBoxProps) => (
  <div
    className={cn(
      'relative flex items-center gap-2 rounded-[18px] border [transition:border-color_.15s,background_.15s]',
      SIZES[size].box,
      invalid
        ? 'border-rd bg-[rgba(255,93,85,.06)]'
        : 'border-ln2 bg-s2 focus-within:border-ac',
    )}
  >
    <input
      inputMode="decimal"
      autoComplete="off"
      placeholder="0.00"
      aria-invalid={invalid}
      className={cn(
        'w-full flex-1 border-0 bg-transparent font-bold tracking-[-.02em] outline-none',
        SIZES[size].input,
        invalid && 'text-rd',
      )}
      {...inputProps}
    />
    {trailing}
  </div>
)

/** Row under an amount box: helper/error text and an optional action (`.ameta`). */
export const AmountMeta = ({
  id,
  children,
}: {
  readonly id: string
  readonly children: ReactNode
}) => (
  <div
    id={id}
    className="mx-0.5 mt-2.5 mb-0 flex min-h-[34px] items-center justify-between gap-2.5 text-[13px] text-mu"
  >
    {children}
  </div>
)
