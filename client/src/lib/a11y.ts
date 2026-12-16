import type { KeyboardEvent } from 'react'

/** Enter/Space activates a non-button element with role="button" or "radio". */
export const activateOnKey =
  (action: () => void) =>
  (e: KeyboardEvent<HTMLElement>): void => {
    if (e.target !== e.currentTarget) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      action()
    }
  }
