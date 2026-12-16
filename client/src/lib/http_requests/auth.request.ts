import { http } from '#/lib/http-client'
import type { AuthSession } from '#/types/api'

/** POST /v1/auth/otp/request: emails a 6-digit sign-in code (sign-up and log-in alike). */
export const requestOtp = async (email: string): Promise<void> => {
  await http.post('/auth/otp/request', { email })
}

/** POST /v1/auth/otp/verify: exchanges the code for an access token. */
export const verifyOtp = async (
  email: string,
  code: string,
): Promise<AuthSession> =>
  (await http.post<AuthSession>('/auth/otp/verify', { email, code })).data
