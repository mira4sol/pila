const AUTO_PAY_KEY = 'pila.payment-link.autopay'

/** Remember a payment link shortId so signing in returns straight into Pay with Pila. */
export const schedulePaymentLinkAutoPay = (shortId: string): void => {
  try {
    sessionStorage.setItem(AUTO_PAY_KEY, shortId)
  } catch {
    // Storage may be unavailable in restricted contexts; user can click Pay once back.
  }
}

/** One-shot read-and-clear for a pending auto-pay after login. */
export const consumePaymentLinkAutoPay = (shortId: string): boolean => {
  try {
    if (sessionStorage.getItem(AUTO_PAY_KEY) !== shortId) return false
    sessionStorage.removeItem(AUTO_PAY_KEY)
    return true
  } catch {
    return false
  }
}

/** Extracts the payment shortId from a safe internal `/payment/:shortId` redirect path. */
export const parsePaymentRedirect = (
  value: unknown,
): { readonly path: string; readonly shortId: string } | null => {
  if (typeof value !== 'string') return null
  const match = /^\/payment\/([0-9A-Za-z_-]{1,64})$/.exec(value)
  if (!match) return null
  return { path: value, shortId: match[1] }
}

export type AdminRedirectPath = '/admin' | '/admin/users'

/** Accepts only safe internal `/admin` or `/admin/users` paths for post-login redirect. */
export const parseAdminRedirect = (value: unknown): AdminRedirectPath | null => {
  if (value === '/admin' || value === '/admin/users') return value
  return null
}
