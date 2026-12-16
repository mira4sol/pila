export const APP_ORIGIN = /^https?:/.test(window.location.origin)
  ? window.location.origin
  : 'https://wallet.example'

export const NG_BANKS = [
  'Access Bank',
  'First Bank',
  'GTBank',
  'Kuda',
  'Moniepoint',
  'Opay',
  'UBA',
  'Zenith Bank',
] as const

/** Names returned by the (simulated) NGN account name lookup. */
export const LOOKUP_NAMES = [
  'Amina Bello',
  'Ifeoma Nwosu',
  'Segun Balogun',
  'Hauwa Musa',
  'Kelechi Eze',
  'Bisi Adebayo',
] as const

export const MY_CKB_ADDRESS =
  'ckb1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqdtl4y8ufzr9nkxu0qzkcfcrp7x9d6kq3eygkjcqw5ah2'

export const SAMPLE_CKB_ADDRESS =
  'ckb1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqw4k3l8cv9vr6xh2eu9nhqfz7fw7tu5ymm9lfq'

export const PATTERNS = {
  email: /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i,
  invoice: /^fib[bdt][0-9]*1[0-9a-z]{30,}$/i,
  address: /^ck[bt]1[0-9a-z]{40,}$/,
} as const

/** Sheet transition length in ms (matches the CSS transition). */
export const SHEET_TRANSITION_MS = 340

export const DESKTOP_MIN_WIDTH = 900
