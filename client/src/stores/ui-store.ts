import { create } from 'zustand'
import type { TxFilterKey } from '#/lib/transactions'
import type { AssetSymbol } from '#/types/wallet'

export type SheetView =
  | 'w-pick'
  | 'w-user'
  | 'w-inv'
  | 'w-nearby'
  | 'w-nearby-connect'
  | 'w-l1'
  | 'w-bank'
  | 'w-bank-add'
  | 'w-amt'
  | 'w-review'
  | 'progress'
  | 'detail'
  | 'assets'
  | 'settings'
  | 'd-main'
  | 'd-inv'
  | 'd-l1'
  | 'd-nearby'

type SheetState = {
  readonly open: boolean
  readonly view: SheetView | null
  readonly stack: readonly SheetView[]
  readonly txId: string | null
  /** Changes on animated navigation: replays the fade and resets scroll. */
  readonly navKey: number
}

export type ModalContent =
  | { readonly kind: 'logout' }
  | {
      readonly kind: 'share'
      readonly sessionId: string
      readonly asset: AssetSymbol
      readonly amount: number | null
    }

export type ToastAction = {
  readonly label: string
  readonly run: () => void
}

type ToastState = {
  readonly open: boolean
  readonly message: string
  readonly action: ToastAction | null
}

type UiState = {
  sheet: SheetState
  modal: { readonly open: boolean; readonly content: ModalContent | null }
  toast: ToastState
  scannerOpen: boolean
  assetMenuOpen: boolean
  txFilter: TxFilterKey
  txQuery: string

  openSheet: (view: SheetView) => void
  goTo: (view: SheetView) => void
  back: () => void
  closeSheet: () => void
  /** Swap the current view without animation (the original's "still" render). */
  replaceView: (view: SheetView, options?: { clearStack?: boolean }) => void
  /** Jump to a view with a fresh stack, animated. */
  resetTo: (view: SheetView) => void
  setSheetTx: (txId: string | null) => void

  openModal: (content: ModalContent) => void
  closeModal: () => void

  showToast: (message: string, action?: ToastAction) => void
  hideToast: () => void

  setScannerOpen: (open: boolean) => void
  setAssetMenuOpen: (open: boolean) => void
  setTxFilter: (filter: TxFilterKey) => void
  setTxQuery: (query: string) => void
}

let toastTimer: ReturnType<typeof setTimeout> | undefined

export const useUiStore = create<UiState>()((set, get) => ({
  sheet: { open: false, view: null, stack: [], txId: null, navKey: 0 },
  modal: { open: false, content: null },
  toast: { open: false, message: '', action: null },
  scannerOpen: false,
  assetMenuOpen: false,
  txFilter: 'all',
  txQuery: '',

  openSheet: (view) =>
    set((s) => ({
      sheet: {
        ...s.sheet,
        open: true,
        view,
        stack: [],
        navKey: s.sheet.navKey + 1,
      },
      assetMenuOpen: false,
    })),
  goTo: (view) =>
    set((s) => ({
      sheet: {
        ...s.sheet,
        view,
        stack: s.sheet.view ? [...s.sheet.stack, s.sheet.view] : s.sheet.stack,
        navKey: s.sheet.navKey + 1,
      },
      assetMenuOpen: false,
    })),
  back: () =>
    set((s) => {
      const previous = s.sheet.stack.at(-1)
      if (!previous) return s
      return {
        sheet: {
          ...s.sheet,
          view: previous,
          stack: s.sheet.stack.slice(0, -1),
          navKey: s.sheet.navKey + 1,
        },
        assetMenuOpen: false,
      }
    }),
  closeSheet: () =>
    set((s) => ({ sheet: { ...s.sheet, open: false }, assetMenuOpen: false })),
  replaceView: (view, options) =>
    set((s) => ({
      sheet: {
        ...s.sheet,
        view,
        stack: options?.clearStack ? [] : s.sheet.stack,
      },
    })),
  resetTo: (view) =>
    set((s) => ({
      sheet: { ...s.sheet, view, stack: [], navKey: s.sheet.navKey + 1 },
    })),
  setSheetTx: (txId) => set((s) => ({ sheet: { ...s.sheet, txId } })),

  openModal: (content) => set({ modal: { open: true, content } }),
  closeModal: () => set((s) => ({ modal: { ...s.modal, open: false } })),

  showToast: (message, action) => {
    clearTimeout(toastTimer)
    set({ toast: { open: true, message, action: action ?? null } })
    toastTimer = setTimeout(() => get().hideToast(), action ? 4500 : 2200)
  },
  hideToast: () => set((s) => ({ toast: { ...s.toast, open: false } })),

  setScannerOpen: (scannerOpen) => set({ scannerOpen }),
  setAssetMenuOpen: (assetMenuOpen) => set({ assetMenuOpen }),
  setTxFilter: (txFilter) => set({ txFilter }),
  setTxQuery: (txQuery) => set({ txQuery }),
}))
