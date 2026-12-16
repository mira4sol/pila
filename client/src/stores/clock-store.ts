import { create } from 'zustand'

type ClockState = {
  /** Updated every second by the live ticker so relative times re-render. */
  now: number
  setNow: (now: number) => void
}

export const useClockStore = create<ClockState>()((set) => ({
  now: Date.now(),
  setNow: (now) => set({ now }),
}))

export const useNow = (): number => useClockStore((s) => s.now)
