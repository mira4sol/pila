import { Icon } from '#/components/ui/icon'
import { cn } from '#/lib/cn'
import type { IconName } from '#/types/icon'

const SIZES = {
  md: 'size-11 rounded-[14px]',
  sm: 'size-10 rounded-xl',
} as const

type IconTileProps = {
  readonly icon: IconName
  readonly size?: keyof typeof SIZES
}

/** Orange-tinted square holding an icon (`.oi`). */
export const IconTile = ({ icon, size = 'md' }: IconTileProps) => (
  <span
    className={cn(
      'grid flex-none place-items-center bg-acs text-ac',
      SIZES[size],
    )}
  >
    <Icon name={icon} />
  </span>
)
