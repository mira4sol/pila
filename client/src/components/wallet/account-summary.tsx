import { Avatar } from '#/components/ui/avatar'
import { Skeleton } from '#/components/ui/skeleton'
import { useCurrentUser } from '#/hooks/use-current-user'
import { cn } from '#/lib/cn'
import { maskEmail } from '#/lib/format'

/** Avatar, name and partly hidden email of the signed-in user. */
export const AccountSummary = ({
  className,
}: {
  readonly className?: string
}) => {
  const user = useCurrentUser()
  if (!user)
    return (
      <div
        className={cn(
          'flex items-center gap-3.5 rounded-[18px] border border-ln bg-s2',
          className,
        )}
      >
        <Skeleton className="size-[52px] flex-none rounded-full" />
        <span className="flex min-w-0 flex-1 flex-col gap-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-3.5 w-44 max-w-full" />
        </span>
      </div>
    )
  return (
    <div
      className={cn(
        'flex items-center gap-3.5 rounded-[18px] border border-ln bg-s2',
        className,
      )}
    >
      <Avatar name={user.name} size="lg" />
      <span className="min-w-0">
        <b className="block text-[17px] font-bold">{user.name}</b>
        <small
          className="mt-0.5 block font-mono text-[14px] break-all text-mu"
          aria-label="Email, partly hidden"
        >
          {maskEmail(user.email)}
        </small>
      </span>
    </div>
  )
}
