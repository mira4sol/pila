import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Icon } from '#/components/ui/icon'
import { Spinner } from '#/components/ui/spinner'
import { cn } from '#/lib/cn'
import { DESKTOP_MIN_WIDTH } from '#/lib/constants'
import { notify } from '#/stores/actions'
import { useUiStore } from '#/stores/ui-store'

/** Pulled distance (after rubber-band damping) required to trigger a reload. */
const TRIGGER_PX = 62
/** Maximum visual pull distance. */
const MAX_PULL_PX = 96
/** Resting height while the refresh spinner is active. */
const HOLDING_PX = 52
/** Minimum spinner duration so fast responses don't flicker. */
const MIN_SPIN_MS = 400
/** Minimum downward pixels before we commit to a pull gesture. */
const ACTIVATION_SLOP_PX = 10

type Phase = 'idle' | 'pulling' | 'armed' | 'refreshing'

type PullToRefreshProps = {
  readonly onRefresh: () => Promise<void>
  readonly children: ReactNode
}

const isOverlayOpen = (): boolean => {
  const { sheet, modal, scannerOpen } = useUiStore.getState()
  return sheet.open || modal.open || scannerOpen
}

const isFormControl = (target: EventTarget | null): boolean => {
  if (!(target instanceof Element)) return false
  return Boolean(target.closest('input, textarea, select'))
}

const getScrollTop = (): number =>
  window.scrollY ||
  document.documentElement.scrollTop ||
  document.body.scrollTop ||
  0

/** Asymptotic rubber-band curve for natural pull resistance. */
const applyResistance = (dy: number): number =>
  MAX_PULL_PX * (1 - Math.exp(-dy / 145))

/**
 * Mobile-only swipe-down-to-reload wrapper for Home and Transactions.
 * Inert on desktop viewports (>= 900px) and while sheets/modals/scanner are open.
 */
export const PullToRefresh = ({ onRefresh, children }: PullToRefreshProps) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const onRefreshRef = useRef(onRefresh)
  onRefreshRef.current = onRefresh

  const [pullPx, setPullPx] = useState(0)
  const [phase, setPhase] = useState<Phase>('idle')
  const phaseRef = useRef<Phase>('idle')
  phaseRef.current = phase

  const pullRef = useRef(0)
  pullRef.current = pullPx

  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    let tracking = false
    let dragging = false
    let startX = 0
    let startY = 0
    let cancelled = false

    const reset = () => {
      tracking = false
      dragging = false
      if (phaseRef.current !== 'refreshing') {
        setPullPx(0)
        setPhase('idle')
      }
    }

    const onTouchStart = (e: TouchEvent) => {
      if (window.innerWidth >= DESKTOP_MIN_WIDTH) return
      if (phaseRef.current === 'refreshing') return
      if (e.touches.length !== 1) return
      if (isOverlayOpen() || isFormControl(e.target)) return
      if (getScrollTop() > 1) return

      const touch = e.touches[0]
      startX = touch.clientX
      startY = touch.clientY
      tracking = true
      dragging = false
    }

    const onTouchMove = (e: TouchEvent) => {
      if (!tracking || e.touches.length !== 1) return
      const touch = e.touches[0]
      const dx = touch.clientX - startX
      const dy = touch.clientY - startY

      if (!dragging) {
        if (dy < 0 || getScrollTop() > 1) {
          tracking = false
          return
        }
        // Let horizontal swipes or small jitter pass through untouched.
        if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > ACTIVATION_SLOP_PX) {
          tracking = false
          return
        }
        if (dy < ACTIVATION_SLOP_PX) return
        dragging = true
      }

      if (dy <= 0) {
        setPullPx(0)
        setPhase('idle')
        return
      }

      if (e.cancelable) e.preventDefault()
      const damped = applyResistance(dy - ACTIVATION_SLOP_PX)
      setPullPx(damped)
      setPhase(damped >= TRIGGER_PX ? 'armed' : 'pulling')
    }

    const onTouchEnd = () => {
      if (!tracking) return
      const wasDragging = dragging
      tracking = false
      dragging = false

      if (!wasDragging) return

      if (pullRef.current < TRIGGER_PX) {
        setPullPx(0)
        setPhase('idle')
        return
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setPullPx(0)
        setPhase('idle')
        notify('You’re offline. Connect to refresh.')
        return
      }

      setPhase('refreshing')
      setPullPx(HOLDING_PX)

      const started = Date.now()
      void onRefreshRef
        .current()
        .catch(() => undefined)
        .finally(() => {
          const remaining = Math.max(0, MIN_SPIN_MS - (Date.now() - started))
          setTimeout(() => {
            if (cancelled) return
            setPullPx(0)
            setPhase('idle')
          }, remaining)
        })
    }

    el.addEventListener('touchstart', onTouchStart, { passive: true })
    el.addEventListener('touchmove', onTouchMove, { passive: false })
    el.addEventListener('touchend', onTouchEnd, { passive: true })
    el.addEventListener('touchcancel', reset, { passive: true })

    return () => {
      cancelled = true
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
      el.removeEventListener('touchcancel', reset)
    }
  }, [])

  const progress = Math.min(1, pullPx / TRIGGER_PX)
  const isPulling = phase === 'pulling' || phase === 'armed'
  const showIndicator = pullPx > 2 || phase === 'refreshing'

  return (
    <div ref={containerRef} className="relative">
      {/* Mobile-only pull-to-refresh indicator */}
      <div
        aria-live="polite"
        className={cn(
          'pointer-events-none flex items-center justify-center overflow-hidden dt:hidden',
          !isPulling && '[transition:height_.26s_cubic-bezier(.2,.8,.2,1),opacity_.2s]',
        )}
        style={{
          height: `${Math.round(pullPx)}px`,
          opacity: showIndicator ? Math.min(1, progress * 1.25) : 0,
        }}
      >
        <div
          className={cn(
            'inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[12px] font-semibold shadow-[0_6px_20px_rgba(0,0,0,.35)] [transition:border-color_.15s,color_.15s,background-color_.15s]',
            phase === 'armed' || phase === 'refreshing'
              ? 'border-[rgba(245,151,58,.4)] bg-s2 text-ac'
              : 'border-ln bg-s1 text-mu',
          )}
        >
          {phase === 'refreshing' ? (
            <>
              <Spinner size="xs" />
              <span>Refreshing…</span>
            </>
          ) : (
            <>
              <span
                className="inline-flex [transition:transform_.18s]"
                style={{
                  transform:
                    phase === 'armed'
                      ? 'rotate(180deg)'
                      : `rotate(${Math.round(progress * 150)}deg)`,
                }}
              >
                <Icon name="down" className="size-3.5" />
              </span>
              <span>
                {phase === 'armed' ? 'Release to refresh' : 'Pull to refresh'}
              </span>
            </>
          )}
        </div>
      </div>

      {children}
    </div>
  )
}
