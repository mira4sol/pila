export const APP_ORIGIN = /^https?:/.test(window.location.origin)
  ? window.location.origin
  : 'https://wallet.example'

export const PATTERNS = {
  email: /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i,
  invoice: /^fib[bdt][0-9]*1[0-9a-z]{30,}$/i,
  address: /^ck[bt]1[0-9a-z]{40,}$/,
} as const

/** Sheet transition length in ms (matches the CSS transition). */
export const SHEET_TRANSITION_MS = 340

export const DESKTOP_MIN_WIDTH = 900
