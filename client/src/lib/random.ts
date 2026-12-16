const HEX = '0123456789abcdef'
export const BECH32 = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'
const SESSION_CHARS =
  'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'

export const randomString = (length: number, charset: string): string =>
  Array.from(
    { length },
    () => charset[Math.floor(Math.random() * charset.length)],
  ).join('')

export const randomHex = (length: number): string => randomString(length, HEX)

export const randomItem = <T>(items: readonly T[]): T =>
  items[Math.floor(Math.random() * items.length)]

/** A Fiber invoice string; the amount (if any) is encoded in micro units. */
export const generateInvoice = (amount: string): string => {
  const a = parseFloat(amount)
  return `fibb${a > 0 ? String(Math.round(a * 1e6)) : ''}1${randomString(126, BECH32)}`
}

export const generateSessionId = (): string => randomString(8, SESSION_CHARS)

export const generateTxRef = (): string => `0x${randomHex(64)}`

export const generateCkbAddress = (): string =>
  `ckb1qyq${randomString(39, BECH32)}`

/** FNV-1a 32-bit hash. */
export const hashString = (value: string): number => {
  let h = 2166136261
  for (const c of value) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return h >>> 0
}
