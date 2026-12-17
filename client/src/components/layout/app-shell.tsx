import type { ReactNode } from 'react'
import { BottomNav } from '#/components/layout/bottom-nav'
import { Sidebar } from '#/components/layout/sidebar'
import { Modal } from '#/components/overlays/modal'
import { QrScanner } from '#/components/overlays/qr-scanner'
import { Sheet } from '#/components/sheet/sheet'
import { useActivityWatcher } from '#/hooks/use-activity-watcher'
import { useEscapeToClose, useLiveTicker } from '#/hooks/use-app-effects'
import { useDeviceKeyEnrollment } from '#/hooks/use-device-key'
import { useUiStore } from '#/stores/ui-store'

/** Sidebar + page layout with every app-wide overlay. */
export const AppShell = ({ children }: { readonly children: ReactNode }) => {
  useLiveTicker()
  useEscapeToClose()
  useActivityWatcher()
  useDeviceKeyEnrollment()
  const scannerOpen = useUiStore((s) => s.scannerOpen)

  return (
    <>
      <div className="grid min-h-full grid-cols-[300px_minmax(0,1fr)] max-dt:block">
        <Sidebar />
        <main className="w-full max-w-[1200px] px-[clamp(20px,4vw,56px)] pt-7 pb-[72px] max-dt:mx-auto max-dt:max-w-[560px] max-dt:px-4 max-dt:pt-[max(14px,env(safe-area-inset-top))] max-dt:pb-[130px]">
          {children}
        </main>
      </div>
      <BottomNav />
      <Sheet />
      <Modal />
      {scannerOpen ? <QrScanner /> : null}
    </>
  )
}
