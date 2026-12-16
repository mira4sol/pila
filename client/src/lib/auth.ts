import { requestOtp, verifyOtp } from '#/lib/http_requests/auth.request'
import type { AuthSession } from '#/types/api'
import type { User } from '#/types/wallet'

export const OTP_LENGTH = 6
export const RESEND_SECONDS = 60

/** Emails a one-time sign-in code. One flow serves sign-up and log-in. */
export const requestSignInCode = (email: string): Promise<void> =>
  requestOtp(email)

/** Exchanges the emailed code for a session; rejects with ApiError (401 for a wrong code). */
export const verifySignInCode = (
  email: string,
  code: string,
): Promise<AuthSession> => verifyOtp(email, code)

const capitalize = (word: string): string =>
  word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()

/** Accounts have only an email, so the display name is built from it. */
export const userFromEmail = (email: string): User => {
  const words = email
    .slice(0, email.indexOf('@'))
    .split(/[._+-]+/)
    .filter((w) => /^[a-z]/i.test(w))
  return {
    name: words.length
      ? words.slice(0, 2).map(capitalize).join(' ')
      : 'Pila user',
    email,
  }
}
