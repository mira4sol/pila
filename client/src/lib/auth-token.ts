/*
 * The access token (JWT) lives in a first-party cookie in web browsers so a
 * reload stays signed in until expiry. Inside Capacitor iOS (capacitor://
 * scheme), WebKit drops cookies across restarts, so we also mirror the token
 * with its expiry in localStorage when running on a non-http(s) scheme.
 */

const TOKEN_COOKIE = 'pila_token'
const TOKEN_STORAGE_KEY = 'pila_token_fallback'

const usesStorageFallback = (): boolean =>
  typeof window !== 'undefined' &&
  window.location.protocol !== 'http:' &&
  window.location.protocol !== 'https:'

const readCookie = (name: string): string | null => {
  const prefix = `${name}=`
  const match = document.cookie
    .split('; ')
    .find((part) => part.startsWith(prefix))
  return match ? decodeURIComponent(match.slice(prefix.length)) : null
}

const writeCookie = (name: string, value: string, maxAgeSeconds: number) => {
  const secure = window.location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${name}=${encodeURIComponent(value)}; Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}; Path=/; SameSite=Strict${secure}`
}

const readStoredToken = (): string | null => {
  try {
    const raw = localStorage.getItem(TOKEN_STORAGE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'token' in parsed &&
      'expiresAt' in parsed &&
      typeof parsed.token === 'string' &&
      typeof parsed.expiresAt === 'number'
    ) {
      if (parsed.expiresAt > Date.now()) return parsed.token
      localStorage.removeItem(TOKEN_STORAGE_KEY)
    }
    return null
  } catch {
    return null
  }
}

export const getAuthToken = (): string | null => {
  const fromCookie = readCookie(TOKEN_COOKIE)
  if (fromCookie) return fromCookie
  return usesStorageFallback() ? readStoredToken() : null
}

export const saveAuthToken = (token: string, expiresInSeconds: number): void => {
  writeCookie(TOKEN_COOKIE, token, expiresInSeconds)
  if (usesStorageFallback()) {
    try {
      localStorage.setItem(
        TOKEN_STORAGE_KEY,
        JSON.stringify({
          token,
          expiresAt: Date.now() + Math.max(0, expiresInSeconds) * 1000,
        }),
      )
    } catch {
      // Ignore storage quota errors
    }
  }
}

export const clearAuthToken = (): void => {
  writeCookie(TOKEN_COOKIE, '', 0)
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY)
  } catch {
    // Ignore storage errors
  }
}
