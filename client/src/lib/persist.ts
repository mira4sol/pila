import { createJSONStorage } from 'zustand/middleware'
import type { StateStorage } from 'zustand/middleware'

const noopStorage: StateStorage = {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
}

/**
 * Wraps localStorage so private-mode restrictions or quota errors degrade
 * cleanly instead of crashing store initialization or state updates.
 */
const createSafeStorage = (): StateStorage => {
  if (typeof window === 'undefined') return noopStorage
  return {
    getItem: (name) => {
      try {
        return window.localStorage.getItem(name)
      } catch {
        return null
      }
    },
    setItem: (name, value) => {
      try {
        window.localStorage.setItem(name, value)
      } catch {
        // Ignore quota or privacy-mode storage failures; in-memory state still works.
      }
    },
    removeItem: (name) => {
      try {
        window.localStorage.removeItem(name)
      } catch {
        // Ignore storage removal errors.
      }
    },
  }
}

export const safeJsonStorage = createJSONStorage(createSafeStorage)

/* ---------- boundary type guards for persisted JSON ---------- */

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const isString = (value: unknown): value is string =>
  typeof value === 'string'

export const isNullableString = (value: unknown): value is string | null =>
  value === null || typeof value === 'string'

export const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

export const isNullableNumber = (value: unknown): value is number | null =>
  value === null || isFiniteNumber(value)

export const isBoolean = (value: unknown): value is boolean =>
  typeof value === 'boolean'

export const isOneOf = <T extends string>(
  value: unknown,
  allowed: readonly T[],
): value is T => allowed.some((item) => item === value)

export const isArrayOf = <T>(
  value: unknown,
  guard: (item: unknown) => item is T,
): value is readonly T[] => Array.isArray(value) && value.every(guard)
