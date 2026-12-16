import { Avatar } from '#/components/ui/avatar'
import { cn } from '#/lib/cn'
import { maskEmail } from '#/lib/format'
import { useUserStore } from '#/stores/user-store'

/** Avatar, name and partly hidden email of the signed-in user. */
export const AccountSummary = ({
  className,
}: {
  readonly className?: string
}) => {
  const user = useUserStore((s) => s.user)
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
