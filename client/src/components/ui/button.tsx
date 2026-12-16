import type { ComponentProps } from 'react'
import { cn } from '#/lib/cn'

const VARIANTS = {
  primary: 'bg-ac text-aci hover:brightness-[1.06]',
  secondary: 'border border-ln2 bg-s2 hover:bg-s3',
  danger: 'bg-rds text-rd hover:brightness-[1.2]',
  /** Secondary button on the black QR scanner screen. */
  glass:
    'border border-[rgba(255,255,255,.18)] bg-[rgba(255,255,255,.1)] text-white',
  ghost: 'text-mu hover:text-tx',
} as const

const SIZES = {
  md: 'min-h-[54px] px-5 text-[16px]',
  sm: 'min-h-[46px] px-[22px] text-[15px]',
} as const

type ButtonProps = ComponentProps<'button'> & {
  readonly variant?: keyof typeof VARIANTS
  readonly size?: keyof typeof SIZES
  readonly wide?: boolean
}

export const Button = ({
  variant = 'primary',
  size = 'md',
  wide = false,
  className,
  type = 'button',
  ...rest
}: ButtonProps) => (
  <button
    type={type}
    className={cn(
      'inline-flex items-center justify-center gap-2 rounded-full text-center [transition:filter_.15s,opacity_.15s,background_.15s] disabled:cursor-not-allowed disabled:opacity-[.38] disabled:filter-none',
      variant === 'ghost'
        ? 'min-h-11 px-5 text-[14px] font-semibold'
        : cn('font-bold', SIZES[size]),
      VARIANTS[variant],
      wide && 'w-full',
      className,
    )}
    {...rest}
  />
)

/** Vertical stack of full-width buttons. */
export const ButtonStack = ({ className, ...rest }: ComponentProps<'div'>) => (
  <div className={cn('mt-[18px] grid gap-2', className)} {...rest} />
)

const LINK_TONES = { accent: 'text-ac', light: 'text-ac2' } as const

type LinkButtonProps = ComponentProps<'button'> & {
  readonly tone?: keyof typeof LINK_TONES
}

/** Small text button for a secondary action, e.g. "Try again". */
export const LinkButton = ({
  tone = 'accent',
  className,
  type = 'button',
  ...rest
}: LinkButtonProps) => (
  <button
    type={type}
    className={cn(
      'min-h-9 text-[13px] font-semibold',
      LINK_TONES[tone],
      className,
    )}
    {...rest}
  />
)
