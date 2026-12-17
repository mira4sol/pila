export const MINUTE = 60e3
export const HOUR = 3600e3
export const DAY = 86400e3

export const formatNumber = (n: number, decimals = 2): string =>
  Number(n).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })

export const usd = (n: number): string => `$${formatNumber(n, 2)}`

export const ngn = (n: number): string => `₦${formatNumber(n, 2)}`

/** Shortens a long string to `head…tail`. */
export const shorten = (value: string, head = 6, tail = 4): string =>
  value.length > head + tail + 1
    ? `${value.slice(0, head)}…${value.slice(-tail)}`
    : value

export const timeAgo = (ts: number, now: number = Date.now()): string => {
  const s = Math.round((now - ts) / 1000)
  if (s < 2) return 'just now'
  if (s < 60) return `${s}s ago`
  return `${Math.round(s / 60)}m ago`
}

export const formatTime = (ts: number): string =>
  new Date(ts).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  })

export const dayLabel = (ts: number): string => {
  const d = new Date(ts)
  const t = new Date()
  const a = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const b = new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime()
  const k = Math.round((b - a) / DAY)
  if (k === 0) return 'Today'
  if (k === 1) return 'Yesterday'
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
}

export const formatDateTime = (ts: number): string =>
  `${dayLabel(ts)}, ${formatTime(ts)}`

/** "in 1h 5m" style remaining time, in whole minutes rounded up. */
export const minutesLeft = (until: number, now: number): string => {
  const m = Math.max(0, Math.ceil((until - now) / MINUTE))
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`
}

/** m:ss countdown. */
export const countdown = (until: number, now: number): string => {
  const s = Math.max(0, Math.round((until - now) / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** h:mm:ss (when >= 1h) or mm:ss countdown for invoice expiry. */
export const expiryCountdown = (until: number, now: number): string => {
  const total = Math.max(0, Math.ceil((until - now) / 1000))
  const hours = Math.floor(total / 3600)
  const mins = Math.floor((total % 3600) / 60)
  const secs = total % 60
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export const greeting = (): string => {
  const h = new Date().getHours()
  if (h < 12) return 'Good morning'
  if (h < 17) return 'Good afternoon'
  return 'Good evening'
}

export const initials = (name: string): string =>
  name
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

export const maskEmail = (email: string): string => {
  const at = email.lastIndexOf('@')
  const local = email.slice(0, at)
  const domain = email.slice(at + 1).split('.')
  const tld = domain.pop() ?? ''
  const maskedLocal =
    local.length <= 2
      ? local[0] + '*'.repeat(Math.max(1, local.length - 1))
      : local[0] + '*'.repeat(local.length - 2) + local.slice(-1)
  const maskedDomain = domain
    .map((part) => part[0] + '*'.repeat(Math.max(3, part.length - 1)))
    .join('.')
  return `${maskedLocal}@${maskedDomain}.${tld}`
}

/** Normalises typed amounts: digits and a single decimal point, no leading zeros. */
export const sanitizeAmount = (raw: string): string => {
  let v = raw.replace(/,/g, '.').replace(/[^0-9.]/g, '')
  const i = v.indexOf('.')
  if (i > -1) v = v.slice(0, i + 1) + v.slice(i + 1).replace(/\./g, '')
  if (/^0[0-9]/.test(v)) v = v.replace(/^0+(?=\d)/, '')
  return v
}

export const digitsOnly = (raw: string): string => raw.replace(/\D/g, '')

export const decimalPlaces = (value: string): number =>
  (value.split('.')[1] ?? '').length
