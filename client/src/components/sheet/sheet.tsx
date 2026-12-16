import { useEffect, useLayoutEffect, useRef } from 'react'
import type { PointerEvent } from 'react'
import { useSheetScreen } from '#/components/sheet/sheet-content'
import { IconButton } from '#/components/ui/icon-button'
import { cn } from '#/lib/cn'
import { DESKTOP_MIN_WIDTH, SHEET_TRANSITION_MS } from '#/lib/constants'
import { useUiStore } from '#/stores/ui-store'

const DRAG_CLOSE_DISTANCE = 110

/** Lets phones drag the sheet down by its handle or header to close it. */
const useDragToClose = (onClose: () => void) => {
  const sheet = useRef<HTMLElement>(null)
  const drag = useRef<{ startY: number; dy: number } | null>(null)

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if (window.innerWidth >= DESKTOP_MIN_WIDTH) return
    if (e.target instanceof Element && e.target.closest('button')) return
    drag.current = { startY: e.clientY, dy: 0 }
    if (sheet.current) sheet.current.style.transition = 'none'
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    if (!drag.current || !sheet.current) return
    drag.current.dy = Math.max(0, e.clientY - drag.current.startY)
    sheet.current.style.transform = `translateY(${drag.current.dy}px)`
  }
  const onPointerEnd = () => {
    if (!drag.current) return
    const { dy } = drag.current
    drag.current = null
    if (sheet.current) {
      sheet.current.style.transition = ''
      sheet.current.style.transform = ''
    }
    if (dy > DRAG_CLOSE_DISTANCE) onClose()
  }

  return {
    sheet,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: onPointerEnd,
      onPointerCancel: onPointerEnd,
    },
  }
}

/** Focus the close button when the sheet opens; restore focus when it closes. */
const useSheetFocus = (open: boolean) => {
  const closeButton = useRef<HTMLButtonElement>(null)
  const lastFocus = useRef<Element | null>(null)
  useEffect(() => {
    if (open) {
      lastFocus.current = document.activeElement
      const id = setTimeout(
        () => closeButton.current?.focus({ preventScroll: true }),
        SHEET_TRANSITION_MS,
      )
      return () => clearTimeout(id)
    }
    const previous = lastFocus.current
    if (previous instanceof HTMLElement && document.contains(previous))
      previous.focus({ preventScroll: true })
    return undefined
  }, [open])
  return closeButton
}

/** Bottom sheet on phones, right-hand panel on desktop. */
export const Sheet = () => {
  const { open, stack, navKey } = useUiStore((s) => s.sheet)
  const closeSheet = useUiStore((s) => s.closeSheet)
  const back = useUiStore((s) => s.back)
  const { title, noBack, body } = useSheetScreen()
  const { sheet, handlers } = useDragToClose(closeSheet)
  const closeButton = useSheetFocus(open)
  const scroller = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0
  }, [navKey])

  return (
    <>
      <div
        onClick={closeSheet}
        className={cn(
          'fixed inset-0 z-40 bg-[rgba(0,0,0,.6)] [transition:opacity_.25s]',
          open
            ? 'pointer-events-auto opacity-100'
            : 'pointer-events-none opacity-0',
        )}
      />
      <section
        ref={sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sheet-title"
        aria-hidden={!open}
        className={cn(
          'fixed right-0 bottom-0 left-0 z-50 flex max-h-[92dvh] flex-col rounded-t-[26px] border border-ln bg-s1 shadow-[0_-20px_50px_rgba(0,0,0,.5)] [transition:transform_.34s_cubic-bezier(.2,.8,.2,1)]',
          'dt:top-3 dt:right-3 dt:bottom-3 dt:left-auto dt:max-h-none dt:w-[min(460px,calc(100vw-24px))] dt:rounded-[26px] dt:shadow-[-20px_0_60px_rgba(0,0,0,.5)]',
          open
            ? '[transform:none]'
            : '[transform:translateY(105%)] dt:[transform:translateX(110%)]',
        )}
      >
        <div
          {...handlers}
          className="mx-auto mt-2.5 mb-0 h-[5px] w-10 flex-none rounded-[5px] bg-ln2 dt:hidden"
        />
        <header
          {...handlers}
          className="flex flex-none touch-none items-center gap-2 px-3 py-1.5 dt:px-3.5 dt:pt-4 dt:pb-2"
        >
          <IconButton
            icon="back"
            label="Back"
            onClick={back}
            className={cn((!stack.length || noBack) && 'invisible')}
          />
          <h2 id="sheet-title" className="flex-1 text-center text-[17px]">
            {title}
          </h2>
          <IconButton
            ref={closeButton}
            icon="x"
            label="Close"
            onClick={closeSheet}
          />
        </header>
        <div
          ref={scroller}
          className="overflow-auto overscroll-contain px-5 pt-1 pb-[calc(24px+env(safe-area-inset-bottom))]"
        >
          <div key={navKey} className="animate-fade-up">
            {body}
          </div>
        </div>
      </section>
    </>
  )
}
