import qrcode from 'qrcode-generator'

export type QrMatrix = {
  readonly size: number
  /** SVG path covering every dark module, one unit per module. */
  readonly path: string
}

const FINDER_ORIGINS = (n: number): readonly (readonly [number, number])[] => [
  [0, 0],
  [0, n - 7],
  [n - 7, 0],
]

/** Deterministic placeholder pattern, used only if encoding fails. */
const fallbackDark = (text: string): ((r: number, c: number) => boolean) => {
  const n = 33
  let h = 0
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return (r, c) => {
    for (const [a, b] of FINDER_ORIGINS(n)) {
      if (r >= a && r < a + 7 && c >= b && c < b + 7) {
        const y = r - a
        const x = c - b
        return (
          y === 0 ||
          y === 6 ||
          x === 0 ||
          x === 6 ||
          (y > 1 && y < 5 && x > 1 && x < 5)
        )
      }
    }
    h = (h * 1103515245 + 12345) >>> 0
    return ((h >> 16) & 1) === 1
  }
}

const encode = (
  text: string,
): { size: number; isDark: (r: number, c: number) => boolean } => {
  try {
    const q = qrcode(0, 'H')
    q.addData(text)
    q.make()
    return { size: q.getModuleCount(), isDark: (r, c) => q.isDark(r, c) }
  } catch {
    return { size: 33, isDark: fallbackDark(text) }
  }
}

const cache = new Map<string, QrMatrix>()

export const qrMatrix = (text: string): QrMatrix => {
  const cached = cache.get(text)
  if (cached) return cached
  const { size, isDark } = encode(text)
  let path = ''
  for (let r = 0; r < size; r++)
    for (let c = 0; c < size; c++)
      if (isDark(r, c)) path += `M${c} ${r}h1v1h-1z`
  const matrix = { size, path }
  cache.set(text, matrix)
  return matrix
}
