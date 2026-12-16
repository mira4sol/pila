import type { ComponentProps } from 'react'
import { cn } from '#/lib/cn'

type ChoiceChipProps = ComponentProps<'button'> & {
  readonly selected: boolean
}

/** Rounded filter chip (`.fchip`) that toggles via aria-pressed. */
export const FilterChip = ({
  selected,
  className,
  ...rest
}: ChoiceChipProps) => (
  <button
    type="button"
    aria-pressed={selected}
    className={cn(
      'flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-[14px] font-semibold',
      selected
        ? 'border-[rgba(245,151,58,.35)] bg-acs text-ac'
        : 'border-ln text-mu hover:text-tx',
      className,
    )}
    {...rest}
  />
)

/** Asset chip with an icon (`.chip`), used as a radio. */
export const AssetChip = ({
  selected,
  className,
  ...rest
}: ChoiceChipProps) => (
  <button
    type="button"
    role="radio"
    aria-checked={selected}
    className={cn(
      'flex min-h-11 flex-none items-center gap-2 rounded-full border py-1.5 pr-3.5 pl-1.5 text-[14px] font-bold [transition:border-color_.15s]',
      selected ? 'border-ac bg-acs text-ac' : 'border-ln2',
      className,
    )}
    {...rest}
  />
)
