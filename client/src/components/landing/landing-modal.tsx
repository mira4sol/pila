import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { X } from 'lucide-react'

type LandingModalProps = {
  readonly children: ReactNode
  readonly label: string
  readonly onClose: () => void
}

export const LandingModal = ({
  children,
  label,
  onClose,
}: LandingModalProps) => {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={label}
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="relative">
        <button
          type="button"
          className="close circle absolute z-10"
          aria-label="Close"
          onClick={onClose}
        >
          <X size={18} />
        </button>
        {children}
      </div>
    </dialog>
  )
}
