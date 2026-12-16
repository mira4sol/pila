import { http } from '#/lib/http-client'
import type { UpdateProfileInput, UserProfile } from '#/types/api'

/** GET /v1/me */
export const getMe = async (): Promise<UserProfile> =>
  (await http.get<UserProfile>('/me')).data

/** PATCH /v1/me */
export const updateMe = async (
  input: UpdateProfileInput,
): Promise<UserProfile> => (await http.patch<UserProfile>('/me', input)).data
