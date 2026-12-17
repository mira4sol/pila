import { registerSW } from 'virtual:pwa-register'

/** Minimum gap between visibility-triggered update checks. */
const UPDATE_COOLDOWN_MS = 60_000
/** Periodic check while the installed app stays open online. */
const PERIODIC_CHECK_MS = 60 * 60_000

/**
 * Registers the auto-updating service worker and checks for new builds
 * whenever the app starts online, regains internet, or returns to foreground.
 */
export const registerPwa = (): void => {
  if (!('serviceWorker' in navigator)) return

  let lastCheckedAt = Date.now()

  registerSW({
    immediate: true,
    onRegisteredSW: (_swUrl, registration) => {
      if (!registration) return

      const checkForUpdate = (): void => {
        if (!navigator.onLine) return
        const now = Date.now()
        if (now - lastCheckedAt < UPDATE_COOLDOWN_MS) return
        lastCheckedAt = now
        void registration.update().catch(() => undefined)
      }

      window.addEventListener('online', () => {
        lastCheckedAt = Date.now()
        void registration.update().catch(() => undefined)
      })

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkForUpdate()
      })

      setInterval(checkForUpdate, PERIODIC_CHECK_MS)
    },
  })
}
