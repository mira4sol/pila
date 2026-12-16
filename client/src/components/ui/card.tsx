import type { ComponentProps } from 'react'
import { cn } from '#/lib/cn'

export const CARD_CLASS = 'rounded-card border border-ln bg-s1'

export const Card = ({ className, ...rest }: ComponentProps<'div'>) => (
  <div className={cn(CARD_CLASS, className)} {...rest} />
)

/** Bordered surface used for rows and panels inside the sheet. */
export const PANEL_CLASS = 'rounded-2xl border border-ln bg-s2'
