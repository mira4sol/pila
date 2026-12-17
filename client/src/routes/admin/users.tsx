import { createFileRoute } from '@tanstack/react-router'
import { AdminUsersPage } from '#/components/admin/admin-users-page'
import type { KycStatus } from '#/types/api'

export type AdminUsersKycFilter = 'all' | KycStatus

const KYC_FILTERS = new Set<AdminUsersKycFilter>([
  'all',
  'verified',
  'pending',
  'unverified',
  'failed',
])

const AdminUsersRoute = () => {
  const { kyc } = Route.useSearch()
  return <AdminUsersPage initialKycFilter={kyc ?? 'all'} />
}

export const Route = createFileRoute('/admin/users')({
  validateSearch: (
    search: Record<string, unknown>,
  ): { kyc?: AdminUsersKycFilter } => {
    if (
      typeof search.kyc === 'string' &&
      KYC_FILTERS.has(search.kyc as AdminUsersKycFilter)
    ) {
      return { kyc: search.kyc as AdminUsersKycFilter }
    }
    return {}
  },
  component: AdminUsersRoute,
})
