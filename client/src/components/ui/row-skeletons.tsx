import { LoadingLabel, Skeleton } from '#/components/ui/skeleton'
import { ROW_DIVIDER } from '#/components/ui/list-row'
import { cn } from '#/lib/cn'

const RowText = ({ align = 'left' }: { readonly align?: 'left' | 'right' }) => (
  <span className={cn('flex flex-col gap-2', align === 'right' && 'items-end')}>
    <Skeleton className="h-4 w-28 max-w-full" />
    <Skeleton className="h-3 w-20 max-w-full" />
  </span>
)

/** Placeholder shaped like an AssetRow. */
const AssetRowSkeleton = () => (
  <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3.5 rounded-[14px] px-3.5 py-3">
    <Skeleton className="size-10 rounded-full" />
    <RowText />
    <RowText align="right" />
  </div>
)

/** Placeholder shaped like a TransactionRow. */
const TransactionRowSkeleton = () => (
  <div
    className={cn(
      'relative grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3.5 rounded-[14px] p-3 max-dt:py-4',
      ROW_DIVIDER,
    )}
  >
    <Skeleton className="size-10 rounded-full" />
    <RowText />
    <RowText align="right" />
  </div>
)

type RowsProps = { readonly count: number; readonly label: string }

export const AssetRowsSkeleton = ({ count, label }: RowsProps) => (
  <>
    {Array.from({ length: count }, (_, i) => (
      <AssetRowSkeleton key={i} />
    ))}
    <LoadingLabel>{label}</LoadingLabel>
  </>
)

export const TransactionRowsSkeleton = ({ count, label }: RowsProps) => (
  <>
    {Array.from({ length: count }, (_, i) => (
      <TransactionRowSkeleton key={i} />
    ))}
    <LoadingLabel>{label}</LoadingLabel>
  </>
)
