import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { Button, LinkButton } from '#/components/ui/button'
import { Icon } from '#/components/ui/icon'
import { IconButton } from '#/components/ui/icon-button'
import { Spinner } from '#/components/ui/spinner'
import { cn } from '#/lib/cn'
import { createQrScanController } from '#/lib/qr-scan-controller'
import type { ScanState, ScanStatus } from '#/lib/qr-scan-controller'
import { fillInvoiceFromScan } from '#/stores/actions'
import { useUiStore } from '#/stores/ui-store'

const CORNERS = [
  'top-0 left-0 rounded-[18px_0_0_0] border-r-0 border-b-0',
  'top-0 right-0 rounded-[0_18px_0_0] border-b-0 border-l-0',
  'bottom-0 left-0 rounded-[0_0_0_18px] border-t-0 border-r-0',
  'bottom-0 right-0 rounded-[0_0_18px_0] border-t-0 border-l-0',
] as const

const StatusCard = ({ status }: { readonly status: ScanStatus }) => {
  if (status === 'live') return null
  return (
    <div className="absolute inset-0 grid place-items-center p-6 text-center text-[15px] text-[rgba(255,255,255,.8)]">
      {status === 'start' || status === 'read' ? (
        <div>
          <Spinner size="lg" block className="mx-auto mb-3 text-ac" />
          {status === 'start' ? 'Opening camera…' : 'Reading the QR code…'}
        </div>
      ) : null}
      {status === 'ok' ? (
        <div>
          <Icon
            name="check"
            className="mx-auto mb-2.5 block size-[42px] text-gn"
          />
          Invoice found
        </div>
      ) : null}
      {status === 'nocam' ? (
        <div>
          <Icon name="camoff" className="mx-auto mb-2.5 block size-[42px]" />
          No live camera
        </div>
      ) : null}
    </div>
  )
}

const ScanFrame = ({ status }: { readonly status: ScanStatus }) => {
  if (status !== 'live' && status !== 'start') return null
  const live = status === 'live'
  return (
    <div
      className={cn(
        'absolute top-1/2 left-1/2 aspect-square w-[min(62vw,250px)] -translate-x-1/2 -translate-y-1/2 rounded-[18px]',
        live && 'shadow-[0_0_0_999px_rgba(0,0,0,.45)]',
      )}
    >
      {CORNERS.map((corner) => (
        <i
          key={corner}
          className={cn('absolute size-9 border-4 border-ac', corner)}
        />
      ))}
      {live ? (
        <b className="absolute top-[10%] right-[9%] left-[9%] block h-0.5 animate-scan-line rounded-[2px] bg-ac shadow-[0_0_14px_var(--color-ac)] motion-reduce:top-1/2" />
      ) : null}
    </div>
  )
}

const pickFile =
  (read: (file: File) => void) =>
  (e: ChangeEvent<HTMLInputElement>): void => {
    const file = e.currentTarget.files?.[0]
    e.currentTarget.value = ''
    if (file) read(file)
  }

/** Full-screen QR scanner for paying a Fiber invoice. */
export const QrScanner = () => {
  const close = useUiStore((s) => s.setScannerOpen)
  const [state, setState] = useState<ScanState>({
    status: 'start',
    message: '',
    error: false,
  })
  const video = useRef<HTMLVideoElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const cameraInput = useRef<HTMLInputElement>(null)
  const libraryInput = useRef<HTMLInputElement>(null)
  const [controller] = useState(() =>
    createQrScanController({
      onChange: setState,
      onFound: (invoice) => {
        close(false)
        fillInvoiceFromScan(invoice)
      },
    }),
  )

  useEffect(() => {
    controller.start(video.current)
    const focus = setTimeout(
      () => closeButton.current?.focus({ preventScroll: true }),
      60,
    )
    return () => {
      clearTimeout(focus)
      controller.dispose()
      document
        .querySelector<HTMLElement>('[data-scan-trigger]')
        ?.focus({ preventScroll: true })
    }
  }, [controller])

  const readPhoto = (file: File) => void controller.readPhoto(file)

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-title"
      className="fixed inset-0 z-85 flex flex-col bg-black px-[18px] pt-[max(14px,env(safe-area-inset-top))] pb-[max(18px,env(safe-area-inset-bottom))] text-white"
    >
      <div className="mx-auto flex w-[min(100%,520px)] items-center justify-between gap-2.5">
        <IconButton
          ref={closeButton}
          icon="x"
          label="Close scanner"
          variant="glass"
          onClick={() => close(false)}
        />
        <h2 id="qr-title" className="text-[17px]">
          Scan QR code
        </h2>
        <span className="w-10" />
      </div>
      <div className="relative mx-auto mt-3.5 min-h-[220px] w-[min(100%,520px)] flex-1 overflow-hidden rounded-3xl bg-[#141414]">
        <video
          ref={video}
          playsInline
          muted
          autoPlay
          className={cn(
            'absolute inset-0 size-full object-cover [transition:opacity_.3s]',
            state.status === 'live' ? 'opacity-100' : 'opacity-0',
          )}
        />
        <ScanFrame status={state.status} />
        <StatusCard status={state.status} />
      </div>
      <p
        aria-live="polite"
        className={cn(
          'mx-auto mt-3.5 mb-3 min-h-[22px] max-w-[420px] text-center leading-[1.45]',
          state.error ? 'text-[#ff8a80]' : 'text-[rgba(255,255,255,.75)]',
        )}
      >
        {state.message}
      </p>
      <div className="mx-auto grid w-[min(100%,520px)] gap-2">
        {state.status === 'nocam' ? (
          <Button wide onClick={() => cameraInput.current?.click()}>
            <Icon name="cam" />
            Take a photo of the QR code
          </Button>
        ) : null}
        <Button
          variant="glass"
          wide
          onClick={() => libraryInput.current?.click()}
        >
          <Icon name="img" />
          Choose from photos
        </Button>
        <LinkButton
          tone="light"
          className="mt-1 justify-self-center"
          onClick={controller.loadSample}
        >
          Use a sample QR code
        </LinkButton>
        <input
          ref={cameraInput}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={pickFile(readPhoto)}
        />
        <input
          ref={libraryInput}
          type="file"
          accept="image/*"
          hidden
          onChange={pickFile(readPhoto)}
        />
      </div>
    </div>
  )
}
