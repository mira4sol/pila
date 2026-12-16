import type { ReactNode } from 'react'
import { cn } from '#/lib/cn'

const TONES = {
  success: 'bg-gns text-gn',
  pending: 'bg-acs text-ac',
  danger: 'bg-rds text-rd',
  info: 'bg-bls text-bl',
  muted: 'bg-s3 text-mu',
} as const

export type PillTone = keyof typeof TONES

type PillProps = {
  readonly tone: PillTone
  readonly children: ReactNode
  readonly className?: string
}

export const Pill = ({ tone, children, className }: PillProps) => (
  <span
    className={cn(
      'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] font-semibold whitespace-nowrap',
      TONES[tone],
      className,
    )}
  >
    {children}
  </span>
)
