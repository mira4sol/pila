const required = (name: keyof ImportMetaEnv): string => {
  const value = import.meta.env[name]?.trim()
  if (!value)
    throw new Error(`${name} is not set. Copy client/.env.example to .env.`)
  return value
}

/** Without a scheme the browser resolves the API URL against the page's own origin. */
const absoluteUrl = (name: keyof ImportMetaEnv): string => {
  const value = required(name)
  if (!/^https?:\/\//i.test(value))
    throw new Error(
      `${name} must start with http:// or https:// (got "${value}").`,
    )
  return value.replace(/\/+$/, '')
}

/** Backend base URL, e.g. http://localhost:5000 (no trailing slash, no /v1). */
export const API_URL = absoluteUrl('VITE_API_URL')

/** Dojah hosted KYC link; the session's reference_id is appended to it. */
export const DOJAH_KYC_URL = required('VITE_DOJAH_KYC_URL')
