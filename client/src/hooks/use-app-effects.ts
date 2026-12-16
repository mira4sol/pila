import { useNavigate } from '@tanstack/react-router'
import { useEffect } from 'react'
import { registerNavigate } from '#/lib/navigation'
import { tick } from '#/stores/actions'
import { useUiStore } from '#/stores/ui-store'

/** Transactions advance, invoices expire and the rate moves once a second. */
export const useLiveTicker = (): void => {
  useEffect(() => {
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [])
}

/** Escape closes the topmost layer: scanner, dialog, token menu, then sheet. */
export const useEscapeToClose = (): void => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      const ui = useUiStore.getState()
      if (ui.scannerOpen) ui.setScannerOpen(false)
      else if (ui.modal.open) ui.closeModal()
      else if (ui.assetMenuOpen) ui.setAssetMenuOpen(false)
      else if (ui.sheet.open) ui.closeSheet()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])
}

/** Lets store actions navigate through the router. */
export const useRegisterNavigate = (): void => {
  const navigate = useNavigate()
  useEffect(() => {
    registerNavigate((to) => void navigate({ to }))
  }, [navigate])
}
