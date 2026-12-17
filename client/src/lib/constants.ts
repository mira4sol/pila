export const APP_ORIGIN = /^https?:/.test(window.location.origin)
  ? window.location.origin
  : 'https://wallet.example'

export const PATTERNS = {
  email: /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i,
  invoice: /^fib[bdt][0-9]*1[0-9a-z]{30,}$/i,
  /** CKB testnet address; Pila's L1 support is testnet only for now. */
  address: /^ckt1[0-9a-z]{40,}$/,
  mainnetAddress: /^ckb1[0-9a-z]{40,}$/,
} as const

/** Sheet transition length in ms (matches the CSS transition). */
export const SHEET_TRANSITION_MS = 340

export const DESKTOP_MIN_WIDTH = 900

/** CKB testnet block explorer, for L1 transaction links. */
export const CKB_EXPLORER_TX_URL =
  'https://testnet.explorer.nervos.org/transaction/'
