import type { ComponentProps } from 'react'
import { cn } from '#/lib/cn'

/** Muted intro line at the top of a sheet view. */
export const Lead = ({ className, ...rest }: ComponentProps<'p'>) => (
  <p className={cn('mx-0.5 mt-0 mb-2.5 text-mu', className)} {...rest} />
)

/** Small muted helper text under a field. */
export const Hint = ({ className, ...rest }: ComponentProps<'p'>) => (
  <p
    className={cn('mx-0.5 mt-2 mb-0 text-[13px] text-mu', className)}
    {...rest}
  />
)

/** Small red error text. Margins come from the caller. */
export const ErrorText = ({ className, ...rest }: ComponentProps<'p'>) => (
  <p className={cn('text-[13px] text-rd', className)} role="alert" {...rest} />
)

/** Muted callout box. */
export const Note = ({ className, ...rest }: ComponentProps<'p'>) => (
  <p
    className={cn(
      'mt-3.5 rounded-[14px] bg-s2 px-3.5 py-3 text-left text-[13px] leading-normal text-mu',
      className,
    )}
    {...rest}
  />
)

/** Form label: `.lab`. The first label in a view sits closer to the top. */
export const LABEL_CLASS =
  'mx-0.5 mt-[18px] mb-2 block text-[14px] font-semibold text-mu first:mt-1'

export const Label = ({ className, ...rest }: ComponentProps<'label'>) => (
  <label className={cn(LABEL_CLASS, className)} {...rest} />
)
