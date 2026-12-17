import {
  registerDeviceKey,
  revokeDeviceKey,
} from '#/lib/http_requests/nearby.request'
import {
  buildNearbyAuthPreimage,
  toBase64Url,
} from '#/lib/nearby/protocol'
import type {
  NearbyPaymentAuth,
  NearbyPaymentRequest,
} from '#/lib/nearby/protocol'
import type { EcPublicKeyJwk } from '#/types/api'

const DB_NAME = 'pila-nearby-keys'
const DB_VERSION = 1
const STORE_NAME = 'device_keys'
const RECORD_KEY = 'active'
const META_STORAGE_KEY = 'pila-nearby-device-meta'

/** Lifetime of an offline-signed nearby authorization (5 minutes). */
const AUTH_TTL_SECONDS = 300

export type StoredDeviceKey = {
  readonly userId: string
  readonly keyId: string
  readonly privateKey: CryptoKey
  readonly publicKeyJwk: EcPublicKeyJwk
  readonly enrolledAt: number
}

type StoredMeta = {
  readonly userId: string
  readonly keyId: string
  readonly enrolledAt: number
}

const openKeyDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'))
      return
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () =>
      reject(req.error ?? new Error('Could not open IndexedDB'))
  })

const readMeta = (): StoredMeta | null => {
  try {
    const raw = localStorage.getItem(META_STORAGE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'userId' in parsed &&
      'keyId' in parsed &&
      'enrolledAt' in parsed &&
      typeof parsed.userId === 'string' &&
      typeof parsed.keyId === 'string' &&
      typeof parsed.enrolledAt === 'number'
    ) {
      return {
        userId: parsed.userId,
        keyId: parsed.keyId,
        enrolledAt: parsed.enrolledAt,
      }
    }
    return null
  } catch {
    return null
  }
}

const writeMeta = (meta: StoredMeta | null): void => {
  try {
    if (meta) localStorage.setItem(META_STORAGE_KEY, JSON.stringify(meta))
    else localStorage.removeItem(META_STORAGE_KEY)
  } catch {
    // Ignore storage quota errors; IndexedDB holds the source of truth.
  }
}

/** Synchronous check usable by route guards to know if offline signing is ready for a user. */
export const hasEnrolledNearbyKey = (userId: string | null): boolean => {
  if (!userId) return false
  const meta = readMeta()
  return meta !== null && meta.userId === userId
}

export const readStoredDeviceKey = async (): Promise<StoredDeviceKey | null> => {
  try {
    const db = await openKeyDb()
    return await new Promise<StoredDeviceKey | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const req = tx.objectStore(STORE_NAME).get(RECORD_KEY)
      req.onsuccess = () => {
        const value = req.result as StoredDeviceKey | undefined
        resolve(value ?? null)
      }
      req.onerror = () => reject(req.error ?? new Error('Read failed'))
      tx.oncomplete = () => db.close()
    })
  } catch {
    return null
  }
}

const writeStoredDeviceKey = async (record: StoredDeviceKey): Promise<void> => {
  const db = await openKeyDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    tx.objectStore(STORE_NAME).put(record, RECORD_KEY)
    tx.oncomplete = () => {
      db.close()
      resolve()
    }
    tx.onerror = () => {
      db.close()
      reject(tx.error ?? new Error('Write failed'))
    }
  })
  writeMeta({
    userId: record.userId,
    keyId: record.keyId,
    enrolledAt: record.enrolledAt,
  })
}

const deleteStoredDeviceKey = async (): Promise<void> => {
  writeMeta(null)
  try {
    const db = await openKeyDb()
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).delete(RECORD_KEY)
      tx.oncomplete = () => {
        db.close()
        resolve()
      }
      tx.onerror = () => {
        db.close()
        resolve()
      }
    })
  } catch {
    // Ignore cleanup errors when IndexedDB is unavailable.
  }
}

const detectDeviceLabel = (): string => {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  if (/Android/i.test(ua)) return 'Pila on Android'
  if (/iPhone|iPad|iPod/i.test(ua)) return 'Pila on iOS'
  if (/Macintosh/i.test(ua)) return 'Pila on macOS'
  if (/Windows/i.test(ua)) return 'Pila on Windows'
  return 'Pila device'
}

const randomUuid = (): string => {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

let enrollInFlight: Promise<StoredDeviceKey> | null = null

/**
 * Ensures the signed-in user has a registered non-extractable ECDSA P-256 keypair in IndexedDB.
 * Safe to call repeatedly; reuses existing key or deduplicates concurrent enrollments.
 */
export const ensureDeviceKey = async (
  userId: string,
): Promise<StoredDeviceKey> => {
  const existing = await readStoredDeviceKey()
  if (existing && existing.userId === userId) {
    writeMeta({
      userId: existing.userId,
      keyId: existing.keyId,
      enrolledAt: existing.enrolledAt,
    })
    return existing
  }

  if (enrollInFlight) return enrollInFlight

  enrollInFlight = (async () => {
    const subtle = (globalThis.crypto as Crypto | undefined)?.subtle
    if (!subtle) {
      throw new Error(
        'Web Crypto is unavailable here (HTTPS or localhost is required).',
      )
    }
    const pair = await subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign', 'verify'],
    )
    const exported = await subtle.exportKey('jwk', pair.publicKey)
    if (
      exported.kty !== 'EC' ||
      exported.crv !== 'P-256' ||
      !exported.x ||
      !exported.y
    ) {
      throw new Error('Browser produced an unexpected ECDSA key format.')
    }
    const publicKeyJwk: EcPublicKeyJwk = {
      kty: 'EC',
      crv: 'P-256',
      x: exported.x,
      y: exported.y,
    }
    const registered = await registerDeviceKey({
      publicKeyJwk,
      label: detectDeviceLabel(),
    })
    const record: StoredDeviceKey = {
      userId,
      keyId: registered.id,
      privateKey: pair.privateKey,
      publicKeyJwk,
      enrolledAt: Date.now(),
    }
    await writeStoredDeviceKey(record)
    return record
  })()

  try {
    return await enrollInFlight
  } finally {
    enrollInFlight = null
  }
}

/** Reads the locally stored key offline without touching the network. */
export const getOfflineDeviceKey = async (
  userId: string,
): Promise<StoredDeviceKey | null> => {
  const stored = await readStoredDeviceKey()
  if (!stored || stored.userId !== userId) return null
  return stored
}

/** Signs a single-use, invoice-bound Nearby Payment Authorization completely offline. */
export const signNearbyAuthorization = async (
  userId: string,
  request: NearbyPaymentRequest,
): Promise<NearbyPaymentAuth> => {
  const key = await getOfflineDeviceKey(userId)
  if (!key) {
    throw new Error(
      'This device is not activated for offline nearby payments yet. Connect to the internet once to activate.',
    )
  }

  const nowSec = Math.floor(Date.now() / 1000)
  const fields = {
    n: randomUuid(),
    u: userId,
    k: key.keyId,
    h: request.h.toLowerCase(),
    a: request.a,
    m: request.m,
    r: request.r.toLowerCase(),
    iat: nowSec,
    exp: Math.min(nowSec + AUTH_TTL_SECONDS, request.e + 60),
  }
  const preimage = buildNearbyAuthPreimage(fields)
  const rawSig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key.privateKey,
    new TextEncoder().encode(preimage),
  )

  return {
    v: 1,
    t: 'auth',
    ...fields,
    s: toBase64Url(new Uint8Array(rawSig)),
  }
}

/** Removes the local key on logout and best-effort revokes it on the backend if online. */
export const clearDeviceKey = async (revokeOnline = true): Promise<void> => {
  const stored = await readStoredDeviceKey()
  await deleteStoredDeviceKey()
  if (revokeOnline && stored && navigator.onLine) {
    void revokeDeviceKey(stored.keyId).catch(() => undefined)
  }
}
