import { cn } from '#/lib/cn'
import { useUiStore } from '#/stores/ui-store'

/** Short status message with an optional action, e.g. Undo or View. */
export const Toast = () => {
  const { open, message, action } = useUiStore((s) => s.toast)
  const hideToast = useUiStore((s) => s.hideToast)
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'fixed bottom-[calc(100px+env(safe-area-inset-bottom))] left-1/2 z-90 flex min-h-11 max-w-[calc(100vw-32px)] items-center gap-3.5 rounded-full bg-tx px-[18px] text-[14px] font-semibold text-bg [transition:.22s] dt:bottom-7',
        open
          ? 'pointer-events-auto opacity-100 [transform:translate(-50%,0)]'
          : 'pointer-events-none opacity-0 [transform:translate(-50%,16px)]',
      )}
    >
      {message ? <span>{message}</span> : null}
      {action ? (
        <button
          type="button"
          className="min-h-10 font-bold text-[#b45a07]"
          onClick={() => {
            hideToast()
            action.run()
          }}
        >
          {action.label}
        </button>
      ) : null}
    </div>
  )
}
