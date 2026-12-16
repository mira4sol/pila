import { create } from 'zustand'
import { clearAuthToken, getAuthToken, saveAuthToken } from '#/lib/auth-token'

type SessionState = {
  /** The access token, or null when signed out. Mirrors the auth cookie. */
  token: string | null
  signIn: (token: string, expiresInSeconds: number) => void
  signOut: () => void
}

/** The auth session. The cookie is the source of truth, so a reload stays signed in until the token expires. */
export const useSessionStore = create<SessionState>()((set) => ({
  token: getAuthToken(),
  signIn: (token, expiresInSeconds) => {
    saveAuthToken(token, expiresInSeconds)
    set({ token })
  },
  signOut: () => {
    clearAuthToken()
    set({ token: null })
  },
}))

/** For route guards and actions outside React. An expired cookie is gone, so this also catches expiry. */
export const isSignedIn = (): boolean => {
  const token = getAuthToken()
  if (useSessionStore.getState().token !== token)
    useSessionStore.setState({ token })
  return token !== null
}
