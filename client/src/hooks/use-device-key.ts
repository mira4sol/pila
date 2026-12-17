import { useEffect } from 'react'
import { create } from 'zustand'
import {
  ensureDeviceKey,
  getOfflineDeviceKey,
  hasEnrolledNearbyKey,
} from '#/lib/nearby/device-key'
import { useSessionStore } from '#/stores/session-store'
import { useUserStore } from '#/stores/user-store'

type DeviceKeyStatus = 'unknown' | 'enrolling' | 'ready' | 'unavailable'

type DeviceKeyState = {
  readonly status: DeviceKeyStatus
  readonly keyId: string | null
  readonly error: string
  setState: (patch: Partial<Omit<DeviceKeyState, 'setState'>>) => void
}

export const useDeviceKeyStore = create<DeviceKeyState>()((set) => ({
  status: 'unknown',
  keyId: null,
  error: '',
  setState: (patch) => set(patch),
}))

/**
 * Automatically enrolls an ECDSA P-256 device key while the user is online, and
 * verifies local IndexedDB availability when offline.
 */
export const useDeviceKeyEnrollment = (): void => {
  const userId = useUserStore((s) => s.profile?.id ?? null)
  const token = useSessionStore((s) => s.token)

  useEffect(() => {
    if (!userId) {
      useDeviceKeyStore.getState().setState({
        status: 'unknown',
        keyId: null,
        error: '',
      })
      return
    }

    const controller = new AbortController()
    const isAborted = (): boolean => controller.signal.aborted

    const syncKey = async (): Promise<void> => {
      const local = await getOfflineDeviceKey(userId)
      if (isAborted()) return
      if (local) {
        useDeviceKeyStore.getState().setState({
          status: 'ready',
          keyId: local.keyId,
          error: '',
        })
        return
      }

      if (!navigator.onLine || !token) {
        useDeviceKeyStore.getState().setState({
          status: hasEnrolledNearbyKey(userId) ? 'ready' : 'unavailable',
          keyId: null,
          error:
            'Connect to the internet once while signed in to activate offline nearby payments on this device.',
        })
        return
      }

      useDeviceKeyStore.getState().setState({
        status: 'enrolling',
        error: '',
      })
      try {
        const enrolled = await ensureDeviceKey(userId)
        if (isAborted()) return
        useDeviceKeyStore.getState().setState({
          status: 'ready',
          keyId: enrolled.keyId,
          error: '',
        })
      } catch (err) {
        if (isAborted()) return
        useDeviceKeyStore.getState().setState({
          status: 'unavailable',
          keyId: null,
          error:
            err instanceof Error
              ? err.message
              : 'Could not activate this device for offline payments.',
        })
      }
    }

    void syncKey()
    const onOnline = () => void syncKey()
    window.addEventListener('online', onOnline)
    return () => {
      controller.abort()
      window.removeEventListener('online', onOnline)
    }
  }, [userId, token])
}
