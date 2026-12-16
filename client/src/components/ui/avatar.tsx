import { cn } from '#/lib/cn'
import { initials } from '#/lib/format'

const SIZES = {
  md: 'size-10 text-[14px]',
  lg: 'size-[52px] flex-none text-[17px]',
} as const

type AvatarProps = {
  readonly name: string
  readonly size?: keyof typeof SIZES
}

export const Avatar = ({ name, size = 'md' }: AvatarProps) => (
  <span
    className={cn(
      'grid place-items-center rounded-full bg-s3 font-bold text-ac2',
      SIZES[size],
    )}
  >
    {initials(name)}
  </span>
)
