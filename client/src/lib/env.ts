const required = (name: keyof ImportMetaEnv): string => {
  const value = import.meta.env[name]?.trim()
  if (!value)
    throw new Error(`${name} is not set. Copy client/.env.example to .env.`)
  return value
}

/** Backend origin, e.g. http://localhost:5000 (no trailing slash, no /v1). */
export const API_URL = required('VITE_API_URL').replace(/\/+$/, '')

/** Dojah hosted KYC link; the session's reference_id is appended to it. */
export const DOJAH_KYC_URL = required('VITE_DOJAH_KYC_URL')
