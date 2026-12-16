import type { ComponentProps } from 'react'
import { Icon } from '#/components/ui/icon'
import { cn } from '#/lib/cn'
import type { IconName } from '#/types/icon'

const VARIANTS = {
  default: 'size-[42px] text-mu hover:bg-s2 hover:text-tx',
  /** Remove button inside a recipient row. */
  remove: 'size-[38px] text-mu hover:bg-s2 hover:text-rd',
  /** On the black QR scanner screen. */
  glass: 'size-[42px] bg-[rgba(255,255,255,.12)] text-white',
} as const

type IconButtonProps = ComponentProps<'button'> & {
  readonly icon: IconName
  readonly label: string
  readonly variant?: keyof typeof VARIANTS
}

export const IconButton = ({
  icon,
  label,
  variant = 'default',
  className,
  type = 'button',
  ...rest
}: IconButtonProps) => (
  <button
    type={type}
    aria-label={label}
    className={cn(
      'grid flex-none place-items-center rounded-full',
      VARIANTS[variant],
      className,
    )}
    {...rest}
  >
    <Icon
      name={icon}
      className={variant === 'remove' ? 'size-[18px]' : 'size-5'}
    />
  </button>
)

/** Round outlined control in the phone header (used on buttons and links). */
export const CIRCLE_BUTTON_CLASS =
  'grid size-[46px] place-items-center rounded-full border border-ln bg-s1 text-tx'

export const CircleButton = ({
  className,
  ...rest
}: ComponentProps<'button'>) => (
  <button
    type="button"
    className={cn(CIRCLE_BUTTON_CLASS, className)}
    {...rest}
  />
)
