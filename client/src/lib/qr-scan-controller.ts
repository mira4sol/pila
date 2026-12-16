import { PATTERNS } from '#/lib/constants'
import { createSampleInvoice } from '#/lib/invoice'
import { getQrDecoder, loadImage } from '#/lib/qr-decoder'
import type { QrDecoder } from '#/lib/qr-decoder'

export type ScanStatus = 'start' | 'live' | 'read' | 'ok' | 'nocam'

export type ScanState = {
  readonly status: ScanStatus
  readonly message: string
  readonly error: boolean
}

type ControllerOptions = {
  readonly onChange: (state: ScanState) => void
  /** Called with a valid Fiber invoice once the success state has shown. */
  readonly onFound: (invoice: string) => void
}

const SCAN_INTERVAL_MS = 250
const WRONG_CODE_COOLDOWN_MS = 1800
const FOUND_DELAY_MS = 650
const SAMPLE_DELAY_MS = 900

/**
 * Drives the QR scanner: live camera scanning with a photo fallback.
 * Framework-free so React only renders its state.
 */
export const createQrScanController = ({
  onChange,
  onFound,
}: ControllerOptions) => {
  let active = false
  let stream: MediaStream | null = null
  let video: HTMLVideoElement | null = null
  let decoder: QrDecoder | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let cooldownUntil = 0

  const set = (status: ScanStatus, message = '', error = false) =>
    onChange({ status, message, error })

  const restingStatus = (): ScanStatus => (stream ? 'live' : 'nocam')

  const stop = () => {
    clearTimeout(timer)
    stream?.getTracks().forEach((track) => track.stop())
    stream = null
    if (video) video.srcObject = null
  }

  const handleResult = (raw: string): boolean => {
    const invoice = raw.trim().replace(/^(fiber|lightning):(\/\/)?/i, '')
    if (!PATTERNS.invoice.test(invoice)) {
      cooldownUntil = Date.now() + WRONG_CODE_COOLDOWN_MS
      set(
        restingStatus(),
        'That QR code is not a Fiber invoice. Try another one.',
        true,
      )
      loop()
      return false
    }
    stop()
    set('ok')
    setTimeout(() => {
      if (active) onFound(invoice)
    }, FOUND_DELAY_MS)
    return true
  }

  const loop = () => {
    clearTimeout(timer)
    if (!active || !stream || !decoder || !video) return
    const frame = video
    const decode = decoder
    timer = setTimeout(async () => {
      if (frame.readyState >= 2 && Date.now() > cooldownUntil) {
        const text = await decode(frame).catch(() => null)
        if (text && active && handleResult(text)) return
      }
      loop()
    }, SCAN_INTERVAL_MS)
  }

  const showNoCamera = () =>
    set(
      'nocam',
      'The live camera can’t open here. Take a photo of the QR code instead.',
    )

  const startLive = async () => {
    // mediaDevices is missing on insecure (non-HTTPS) pages despite its type.
    if (
      !('mediaDevices' in navigator) ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      showNoCamera()
      return
    }
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      })
      if (!active) {
        media.getTracks().forEach((track) => track.stop())
        return
      }
      stream = media
      if (video) {
        video.srcObject = media
        await video.play().catch(() => undefined)
      }
      set('live', 'Point your camera at a Fiber invoice QR code.')
      try {
        decoder ??= await getQrDecoder()
      } catch {
        set(
          'live',
          'The QR reader didn’t load. Choose a photo or try again.',
          true,
        )
        return
      }
      loop()
    } catch {
      if (active) showNoCamera()
    }
  }

  return {
    start: (videoElement: HTMLVideoElement | null) => {
      active = true
      cooldownUntil = 0
      video = videoElement
      set('start')
      void startLive()
    },
    dispose: () => {
      active = false
      stop()
    },
    readPhoto: async (file: File) => {
      set('read')
      try {
        decoder ??= await getQrDecoder()
      } catch {
        set(
          restingStatus(),
          'The QR reader didn’t load. Check your connection and try again.',
          true,
        )
        return
      }
      try {
        const image = await loadImage(file)
        const text = await decoder(image)
        if (!active) return
        if (text) handleResult(text)
        else {
          set(
            restingStatus(),
            'No QR code found in that photo. Try again, closer and in good light.',
            true,
          )
          loop()
        }
      } catch {
        if (!active) return
        set(
          restingStatus(),
          'That photo couldn’t be read. Try another one.',
          true,
        )
        loop()
      }
    },
    loadSample: () => {
      stop()
      set('read')
      setTimeout(() => {
        if (active) handleResult(createSampleInvoice())
      }, SAMPLE_DELAY_MS)
    },
  }
}

export type QrScanController = ReturnType<typeof createQrScanController>
