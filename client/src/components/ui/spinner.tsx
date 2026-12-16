import { cn } from '#/lib/cn'

const SIZES = {
  xs: 'size-[11px] border-2',
  sm: 'size-4 border-[2.4px]',
  lg: 'size-[30px] border-[3px]',
} as const

type SpinnerProps = {
  readonly size?: keyof typeof SIZES
  /** Own line (`display: block`) instead of inline with text. */
  readonly block?: boolean
  readonly className?: string
}

/** Small rotating ring that takes the current text colour. */
export const Spinner = ({
  size = 'xs',
  block = false,
  className,
}: SpinnerProps) => (
  <i
    className={cn(
      'flex-none animate-rot rounded-full border-current border-r-transparent',
      block ? 'block' : 'inline-block',
      SIZES[size],
      className,
    )}
  />
)

const DOT_SIZES = { md: 'size-2.5', sm: 'size-2' } as const

/** Orange dot with an expanding ring: "waiting / checking". */
export const PulseDot = ({
  size = 'md',
}: {
  readonly size?: keyof typeof DOT_SIZES
}) => (
  <span
    className={cn(
      'flex-none animate-pulse-ac rounded-full bg-ac',
      DOT_SIZES[size],
    )}
  />
)

/** Blinking dot that takes the current text colour. */
export const BlinkDot = () => (
  <i className="inline-block size-[7px] flex-none animate-blink rounded-full bg-current" />
)
