import { http } from '#/lib/http-client'
import type {
  AdminOverview,
  AdminUpdatableKycStatus,
  AdminUserDetail,
  AdminUserMutationResponse,
  AdminUsersQuery,
  AdminUsersResponse,
  UserRole,
} from '#/types/api'

export const getAdminOverview = async (
  signal?: AbortSignal,
): Promise<AdminOverview> => {
  const { data } = await http.get<AdminOverview>('/admin/overview', { signal })
  return data
}

export const listAdminUsers = async (
  params: AdminUsersQuery = {},
  signal?: AbortSignal,
): Promise<AdminUsersResponse> => {
  const { data } = await http.get<AdminUsersResponse>('/admin/users', {
    params: {
      ...(params.q ? { q: params.q } : {}),
      ...(params.kyc && params.kyc !== 'all' ? { kyc: params.kyc } : {}),
      ...(params.role && params.role !== 'all' ? { role: params.role } : {}),
      ...(params.sort ? { sort: params.sort } : {}),
      ...(params.limit !== undefined ? { limit: params.limit } : {}),
      ...(params.offset !== undefined ? { offset: params.offset } : {}),
    },
    signal,
  })
  return data
}

export const getAdminUserDetail = async (
  userId: string,
  signal?: AbortSignal,
): Promise<AdminUserDetail> => {
  const { data } = await http.get<AdminUserDetail>(
    `/admin/users/${encodeURIComponent(userId)}`,
    { signal },
  )
  return data
}

export const updateAdminUserKyc = async (
  userId: string,
  kycStatus: AdminUpdatableKycStatus,
): Promise<AdminUserMutationResponse> => {
  const { data } = await http.patch<AdminUserMutationResponse>(
    `/admin/users/${encodeURIComponent(userId)}/kyc`,
    { kycStatus },
  )
  return data
}

export const updateAdminUserRole = async (
  userId: string,
  role: UserRole,
): Promise<AdminUserMutationResponse> => {
  const { data } = await http.patch<AdminUserMutationResponse>(
    `/admin/users/${encodeURIComponent(userId)}/role`,
    { role },
  )
  return data
}
