import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { SAMPLE_USER } from '#/lib/seed'

type SessionState = {
  /** Signed-in email, or null when signed out. */
  email: string | null
  /** Emails that have signed in before, to greet returning users. */
  knownEmails: string[]
  signIn: (email: string) => void
  signOut: () => void
}

/** The auth session, kept in localStorage so a reload stays signed in. */
export const useSessionStore = create<SessionState>()(
  persist(
    (set) => ({
      email: null,
      knownEmails: [SAMPLE_USER.email],
      signIn: (email) =>
        set((s) => ({
          email,
          knownEmails: s.knownEmails.includes(email)
            ? s.knownEmails
            : [...s.knownEmails, email],
        })),
      signOut: () => set({ email: null }),
    }),
    {
      name: 'pila-session',
      storage: createJSONStorage(() => localStorage),
    },
  ),
)

/** For route guards and actions outside React. */
export const isSignedIn = (): boolean =>
  useSessionStore.getState().email !== null
