import { SAMPLE_USER } from '#/lib/seed'
import type { User } from '#/types/wallet'

export const OTP_LENGTH = 6
export const RESEND_SECONDS = 60
/** Demo only: this code is rejected, to show the error state. */
export const DEMO_WRONG_CODE = '000000'

const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms))

/* Simulated auth API. Swap these for real requests when the backend is ready. */

/** Emails a one-time sign-in code. One flow serves sign-up and log-in. */
export const requestSignInCode = async (): Promise<void> => {
  await wait(1200)
}

/** Resolves true when the code is accepted. */
export const verifySignInCode = async (code: string): Promise<boolean> => {
  await wait(1100)
  return code !== DEMO_WRONG_CODE
}

const capitalize = (word: string): string =>
  word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()

/** Profile for an email: the sample user, or a name built from the address. */
export const userFromEmail = (email: string): User => {
  if (email.toLowerCase() === SAMPLE_USER.email) return SAMPLE_USER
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
