/*
 * The access token (JWT) lives in a first-party cookie so a reload stays
 * signed in, and the cookie expires with the token. It is set from
 * JavaScript, so it cannot be HttpOnly: the API reads it from the
 * Authorization header, which the HTTP client adds.
 */

const TOKEN_COOKIE = 'pila_token'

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

export const getAuthToken = (): string | null => readCookie(TOKEN_COOKIE)

export const saveAuthToken = (token: string, expiresInSeconds: number): void =>
  writeCookie(TOKEN_COOKIE, token, expiresInSeconds)

export const clearAuthToken = (): void => writeCookie(TOKEN_COOKIE, '', 0)
