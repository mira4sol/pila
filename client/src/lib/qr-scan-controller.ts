import { PATTERNS } from '#/lib/constants'
import { getQrDecoder, loadImage } from '#/lib/qr-decoder'
import type { QrDecoder } from '#/lib/qr-decoder'

export type ScanStatus = 'start' | 'live' | 'read' | 'ok' | 'nocam'

export type ScanState = {
  readonly status: ScanStatus
  readonly message: string
  readonly error: boolean
  readonly torchSupported: boolean
  readonly torchOn: boolean
  readonly zoomSupported: boolean
  readonly zoomLevel: 1 | 2
  readonly canSwitchCamera: boolean
}

type ControllerOptions = {
  readonly onChange: (state: ScanState) => void
  /** Called with a valid Fiber invoice once the success state has shown. */
  readonly onFound: (invoice: string) => void
}

/** Extended camera track capabilities supported on Chrome Android / Samsung WebView. */
type CameraCapabilities = MediaTrackCapabilities & {
  readonly focusMode?: readonly string[]
  readonly torch?: boolean
  readonly zoom?: { readonly min: number; readonly max: number; readonly step?: number }
}

type CameraConstraintSet = MediaTrackConstraintSet & {
  focusMode?: string
  torch?: boolean
  zoom?: number
}

const SCAN_INTERVAL_MS = 140
const WRONG_CODE_COOLDOWN_MS = 1800
const FOUND_DELAY_MS = 650

const isSecondaryLensLabel = (label: string): boolean =>
  /\b(ultra|wide-angle|tele|macro|depth|tof|mono|front|user)\b/i.test(label)

const isBackLensLabel = (label: string): boolean =>
  /\b(back|rear|environment)\b/i.test(label) && !/\b(front|user)\b/i.test(label)

const cameraIndex = (label: string): number => {
  const m = /\bcamera2?\s+(\d+)/i.exec(label)
  return m ? Number(m[1]) : 99
}

/** Ranks rear cameras so the primary 1x wide lens comes first on multi-lens phones (e.g. Galaxy S22+). */
const pickRearCameras = (devices: readonly MediaDeviceInfo[]): MediaDeviceInfo[] => {
  const videos = devices.filter((d) => d.kind === 'videoinput')
  const backs = videos.filter((d) => isBackLensLabel(d.label))
  const list = backs.length ? backs : videos
  return [...list].sort((a, b) => {
    const secA = isSecondaryLensLabel(a.label) ? 1 : 0
    const secB = isSecondaryLensLabel(b.label) ? 1 : 0
    if (secA !== secB) return secA - secB
    return cameraIndex(a.label) - cameraIndex(b.label)
  })
}

const getTrackCapabilities = (
  track: MediaStreamTrack | undefined,
): CameraCapabilities | null => {
  if (!track || typeof track.getCapabilities !== 'function') return null
  try {
    return track.getCapabilities()
  } catch {
    return null
  }
}

const openStream = async (deviceId?: string): Promise<MediaStream> => {
  const attempts: MediaTrackConstraints[] = deviceId
    ? [
        {
          deviceId: { exact: deviceId },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        { deviceId: { exact: deviceId } },
      ]
    : [
        {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        { facingMode: { ideal: 'environment' } },
      ]

  let lastError: unknown
  for (const constraints of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia({
        video: constraints,
        audio: false,
      })
    } catch (error) {
      lastError = error
      // Permission denial won't succeed with relaxed constraints; fail fast.
      if (
        error instanceof DOMException &&
        (error.name === 'NotAllowedError' || error.name === 'SecurityError')
      ) {
        throw error
      }
    }
  }
  if (!deviceId) {
    return navigator.mediaDevices.getUserMedia({ video: true, audio: false })
  }
  throw lastError
}

/**
 * Drives the QR scanner: live Full-HD camera scanning with continuous autofocus,
 * torch, zoom, multi-lens switching, and photo fallback.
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
  let rearCameras: MediaDeviceInfo[] = []
  let activeCameraIdx = 0
  let torchSupported = false
  let torchOn = false
  let zoomSupported = false
  let zoomLevel: 1 | 2 = 1

  const emit = (status: ScanStatus, message = '', error = false) =>
    onChange({
      status,
      message,
      error,
      torchSupported,
      torchOn,
      zoomSupported,
      zoomLevel,
      canSwitchCamera: rearCameras.length > 1,
    })

  const restingStatus = (): ScanStatus => (stream ? 'live' : 'nocam')

  const videoTrack = (): MediaStreamTrack | undefined =>
    stream?.getVideoTracks()[0]

  const resetControls = () => {
    torchSupported = false
    torchOn = false
    zoomSupported = false
    zoomLevel = 1
  }

  const stop = () => {
    clearTimeout(timer)
    stream?.getTracks().forEach((track) => track.stop())
    stream = null
    if (video) video.srcObject = null
    resetControls()
  }

  const applyCameraEnhancements = async (track: MediaStreamTrack | undefined) => {
    const caps = getTrackCapabilities(track)
    if (!track || !caps) {
      resetControls()
      return
    }
    torchSupported = Boolean(caps.torch)
    torchOn = false
    zoomSupported = Boolean(caps.zoom && caps.zoom.max >= 1.8)
    zoomLevel = 1

    const advanced: CameraConstraintSet[] = []
    if (caps.focusMode?.includes('continuous')) {
      advanced.push({ focusMode: 'continuous' })
    }
    if (advanced.length > 0) {
      await track.applyConstraints({ advanced }).catch(() => undefined)
    }
  }

  const handleResult = (raw: string): boolean => {
    const invoice = raw.trim().replace(/^(fiber|lightning):(\/\/)?/i, '')
    if (!PATTERNS.invoice.test(invoice)) {
      cooldownUntil = Date.now() + WRONG_CODE_COOLDOWN_MS
      emit(
        restingStatus(),
        'That QR code is not a Fiber invoice. Try another one.',
        true,
      )
      loop()
      return false
    }
    stop()
    emit('ok')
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

  const showNoCamera = (error?: unknown) => {
    const denied =
      error instanceof DOMException &&
      (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError')
    emit(
      'nocam',
      denied
        ? 'Camera permission was denied. Allow camera access in settings, or take a photo instead.'
        : 'The live camera can’t open here. Take a photo of the QR code instead.',
    )
  }

  const attachAndRun = async (media: MediaStream) => {
    stream = media
    if (video) {
      video.srcObject = media
      await video.play().catch(() => undefined)
    }
    await applyCameraEnhancements(media.getVideoTracks()[0])
    emit('live', 'Point your camera at a Fiber invoice QR code.')
    try {
      decoder ??= await getQrDecoder()
    } catch {
      emit(
        'live',
        'The QR reader didn’t load. Choose a photo or try again.',
        true,
      )
      return
    }
    loop()
  }

  const isActive = (): boolean => active

  const startLive = async (preferredDeviceId?: string) => {
    // mediaDevices is missing on insecure (non-HTTPS) pages despite its type.
    if (
      !('mediaDevices' in navigator) ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      showNoCamera()
      return
    }
    try {
      let media = await openStream(preferredDeviceId)
      if (!isActive()) {
        media.getTracks().forEach((track) => track.stop())
        return
      }

      // Discover rear cameras after permission is granted so we can pick the main 1x lens
      // on multi-camera phones (like Galaxy S22+) and enable lens switching.
      if (
        !preferredDeviceId &&
        typeof navigator.mediaDevices.enumerateDevices === 'function'
      ) {
        const devices = await navigator.mediaDevices
          .enumerateDevices()
          .catch(() => [])
        rearCameras = pickRearCameras(devices)
        const currentId = media.getVideoTracks()[0]?.getSettings().deviceId
        const currentLabel = media.getVideoTracks()[0]?.label ?? ''
        const primary = rearCameras.at(0)

        // If the browser picked a clearly secondary lens (ultrawide/tele/macro), swap to the primary rear lens.
        if (
          primary &&
          currentId &&
          primary.deviceId !== currentId &&
          isSecondaryLensLabel(currentLabel)
        ) {
          media.getTracks().forEach((t) => t.stop())
          try {
            media = await openStream(primary.deviceId)
          } catch {
            media = await openStream()
          }
          if (!isActive()) {
            media.getTracks().forEach((t) => t.stop())
            return
          }
        }

        const finalId = media.getVideoTracks()[0]?.getSettings().deviceId
        const foundIdx = rearCameras.findIndex((d) => d.deviceId === finalId)
        activeCameraIdx = foundIdx >= 0 ? foundIdx : 0
      }

      await attachAndRun(media)
    } catch (error) {
      if (isActive()) showNoCamera(error)
    }
  }

  return {
    start: (videoElement: HTMLVideoElement | null) => {
      active = true
      cooldownUntil = 0
      video = videoElement
      rearCameras = []
      activeCameraIdx = 0
      resetControls()
      emit('start')
      void startLive()
    },
    retry: () => {
      if (!active) return
      stop()
      emit('start')
      void startLive()
    },
    toggleTorch: async () => {
      const track = videoTrack()
      if (!track || !torchSupported) return
      const next = !torchOn
      try {
        await track.applyConstraints({
          advanced: [{ torch: next } as MediaTrackConstraintSet],
        })
        torchOn = next
        emit('live', 'Point your camera at a Fiber invoice QR code.')
      } catch {
        // Ignore unsupported torch toggle at runtime.
      }
    },
    toggleZoom: async () => {
      const track = videoTrack()
      const caps = getTrackCapabilities(track)
      if (!track || !caps?.zoom || !zoomSupported) return
      const next: 1 | 2 = zoomLevel === 1 ? 2 : 1
      const target =
        next === 1 ? caps.zoom.min : Math.min(caps.zoom.max, Math.max(caps.zoom.min, 2))
      try {
        await track.applyConstraints({
          advanced: [{ zoom: target } as MediaTrackConstraintSet],
        })
        zoomLevel = next
        emit('live', 'Point your camera at a Fiber invoice QR code.')
      } catch {
        // Ignore unsupported zoom constraint.
      }
    },
    switchCamera: async () => {
      if (!active || rearCameras.length < 2) return
      activeCameraIdx = (activeCameraIdx + 1) % rearCameras.length
      const nextCam = rearCameras[activeCameraIdx]
      stop()
      emit('start')
      await startLive(nextCam.deviceId)
    },
    refocus: async () => {
      const track = videoTrack()
      const caps = getTrackCapabilities(track)
      if (!track || !caps?.focusMode) return
      try {
        if (caps.focusMode.includes('single-shot')) {
          await track.applyConstraints({
            advanced: [{ focusMode: 'single-shot' } as MediaTrackConstraintSet],
          })
        }
        if (caps.focusMode.includes('continuous')) {
          await track.applyConstraints({
            advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
          })
        }
      } catch {
        // Ignore if device refuses manual refocus.
      }
    },
    dispose: () => {
      active = false
      stop()
    },
    readPhoto: async (file: File) => {
      emit('read')
      try {
        decoder ??= await getQrDecoder()
      } catch {
        emit(
          restingStatus(),
          'The QR reader didn’t load. Check your connection and try again.',
          true,
        )
        return
      }
      try {
        const image = await loadImage(file)
        const text = await decoder(image, { thorough: true })
        if (!active) return
        if (text) handleResult(text)
        else {
          emit(
            restingStatus(),
            'No QR code found in that photo. Try again, closer and in good light.',
            true,
          )
          loop()
        }
      } catch {
        if (!active) return
        emit(
          restingStatus(),
          'That photo couldn’t be read. Try another one.',
          true,
        )
        loop()
      }
    },
  }
}

export type QrScanController = ReturnType<typeof createQrScanController>
