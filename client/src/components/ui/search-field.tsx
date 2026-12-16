import type { ComponentProps } from 'react'
import { Icon } from '#/components/ui/icon'
import { cn } from '#/lib/cn'

const VARIANTS = {
  /** Transactions page filter bar. */
  page: 'flex-[1_1_240px] bg-s1',
  /** Recipient search inside the sheet. */
  sheet: 'mt-0.5 mb-2.5 flex-none bg-s2',
} as const

type SearchFieldProps = Omit<ComponentProps<'input'>, 'type'> & {
  readonly variant?: keyof typeof VARIANTS
}

export const SearchField = ({
  variant = 'page',
  ...rest
}: SearchFieldProps) => (
  <label
    className={cn(
      'flex min-h-11 items-center gap-2 rounded-full border border-ln px-4 text-mu focus-within:border-ac',
      VARIANTS[variant],
    )}
  >
    <Icon name="search" />
    <input
      type="search"
      autoComplete="off"
      className="min-h-[42px] w-full flex-1 border-0 bg-transparent outline-none"
      {...rest}
    />
  </label>
)
