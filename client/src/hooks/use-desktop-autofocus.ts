import { useEffect, useRef } from 'react'
import { DESKTOP_MIN_WIDTH } from '#/lib/constants'

/** Focuses the element shortly after mount, on desktop only (phones would pop the keyboard). */
export const useDesktopAutofocus = <T extends HTMLElement>() => {
  const ref = useRef<T>(null)
  useEffect(() => {
    if (window.innerWidth < DESKTOP_MIN_WIDTH) return
    const id = setTimeout(() => ref.current?.focus({ preventScroll: true }), 60)
    return () => clearTimeout(id)
  }, [])
  return ref
}
