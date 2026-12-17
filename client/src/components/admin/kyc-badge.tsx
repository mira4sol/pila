import { Pill } from '#/components/ui/pill'
import type { PillTone } from '#/components/ui/pill'
import type { KycStatus, UserRole } from '#/types/api'

const KYC_META: Record<
  KycStatus,
  { readonly tone: PillTone; readonly label: string }
> = {
  verified: { tone: 'success', label: 'Verified' },
  pending: { tone: 'pending', label: 'Pending' },
  unverified: { tone: 'muted', label: 'Unverified' },
  failed: { tone: 'danger', label: 'Failed' },
}

export const KycBadge = ({
  status,
  className,
}: {
  readonly status: KycStatus
  readonly className?: string
}) => {
  const { tone, label } = KYC_META[status]
  return (
    <Pill tone={tone} className={className}>
      <span
        aria-hidden="true"
        className="size-1.5 rounded-full bg-current opacity-85"
      />
      {label}
    </Pill>
  )
}

export const RoleBadge = ({
  role,
  className,
}: {
  readonly role: UserRole
  readonly className?: string
}) => (
  <Pill
    tone={role === 'admin' ? 'info' : 'muted'}
    className={className}
  >
    {role === 'admin' ? 'Admin' : 'User'}
  </Pill>
)
