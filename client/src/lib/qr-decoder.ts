/** Reads a QR code from a video frame or image; resolves null when none is found. */
export type QrDecoder = (
  source: HTMLVideoElement | HTMLImageElement,
  options?: { readonly thorough?: boolean },
) => Promise<string | null>

type DetectedBarcode = { readonly rawValue: string }

type BarcodeDetectorInstance = {
  detect: (source: CanvasImageSource) => Promise<DetectedBarcode[]>
}

type BarcodeDetectorConstructor = {
  new (options: { formats: string[] }): BarcodeDetectorInstance
  getSupportedFormats: () => Promise<string[]>
}

type JsQrFn = (
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options?: { inversionAttempts?: 'dontInvert' | 'onlyInvert' | 'attemptBoth' | 'invertFirst' },
) => { readonly data: string } | null

const createNativeDetector =
  async (): Promise<BarcodeDetectorInstance | null> => {
    const Detector = (window as { BarcodeDetector?: BarcodeDetectorConstructor })
      .BarcodeDetector
    if (!Detector) return null
    try {
      const formats = await Detector.getSupportedFormats()
      if (!formats.includes('qr_code')) return null
      return new Detector({ formats: ['qr_code'] })
    } catch {
      return null
    }
  }

let jsQrPromise: Promise<JsQrFn> | null = null
const loadJsQr = (): Promise<JsQrFn> => {
  jsQrPromise ??= import('jsqr').then((m) => m.default)
  return jsQrPromise
}

const sourceSize = (
  source: HTMLVideoElement | HTMLImageElement,
): [number, number] =>
  source instanceof HTMLVideoElement
    ? [source.videoWidth, source.videoHeight]
    : [
        source.naturalWidth || source.width,
        source.naturalHeight || source.height,
      ]

const detectWithNative = async (
  detector: BarcodeDetectorInstance,
  source: CanvasImageSource,
): Promise<string | null> => {
  try {
    const found = await detector.detect(source)
    return found.length ? found[0].rawValue : null
  } catch {
    return null
  }
}

/**
 * Hybrid QR decoder optimized for dense Fiber invoice QR codes on high-res mobile cameras:
 * 1. Fast native BarcodeDetector pass on the full frame (when supported).
 * 2. Native-resolution center-crop pass (keeps dense QR modules crisp instead of downscaling).
 * 3. jsQR fallback (with inversionAttempts: 'attemptBoth') on the center crop & full frame
 *    when BarcodeDetector misses or isn't available.
 */
const buildDecoder = async (): Promise<QrDecoder> => {
  const native = await createNativeDetector()
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas is not available')

  // Eagerly load jsQR when no native detector exists; lazy-load on miss otherwise.
  let jsQR: JsQrFn | null = native ? null : await loadJsQr()
  let frameTick = 0

  const ensureJsQr = async (): Promise<JsQrFn> => {
    jsQR ??= await loadJsQr()
    return jsQR
  }

  const drawCenterCrop = (
    source: HTMLVideoElement | HTMLImageElement,
    w0: number,
    h0: number,
    cropFraction: number,
    maxDim: number,
  ): boolean => {
    const side = Math.round(Math.min(w0, h0) * cropFraction)
    if (side < 64) return false
    const sx = Math.round((w0 - side) / 2)
    const sy = Math.round((h0 - side) / 2)
    const out = Math.min(side, maxDim)
    canvas.width = out
    canvas.height = out
    ctx.drawImage(source, sx, sy, side, side, 0, 0, out, out)
    return true
  }

  const drawFull = (
    source: HTMLVideoElement | HTMLImageElement,
    w0: number,
    h0: number,
    maxDim: number,
  ): void => {
    const k = Math.min(1, maxDim / Math.max(w0, h0))
    canvas.width = Math.max(1, Math.round(w0 * k))
    canvas.height = Math.max(1, Math.round(h0 * k))
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  }

  const decodeCanvasWithJsQr = (fn: JsQrFn): string | null => {
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const res = fn(image.data, canvas.width, canvas.height, {
      inversionAttempts: 'attemptBoth',
    })
    return res ? res.data : null
  }

  return async (source, options) => {
    const [w0, h0] = sourceSize(source)
    if (!w0 || !h0) return null
    const thorough = options?.thorough ?? false
    frameTick += 1

    // 1. Hardware-accelerated full-frame pass
    if (native) {
      const fullHit = await detectWithNative(native, source)
      if (fullHit) return fullHit
    }

    // 2. Center-cropped native-resolution pass (matches the on-screen scan box)
    const cropped = drawCenterCrop(source, w0, h0, 0.72, 1080)
    if (cropped && native) {
      const cropHit = await detectWithNative(native, canvas)
      if (cropHit) return cropHit
    }

    // 3. jsQR pass: every frame when no native detector, every 3rd frame (or thorough photo) as backup
    const runJsQr = !native || thorough || frameTick % 3 === 0
    if (!runJsQr) return null

    const fn = await ensureJsQr()
    if (cropped) {
      const cropHit = decodeCanvasWithJsQr(fn)
      if (cropHit) return cropHit
    }

    // Full-frame jsQR pass for photos or wide QR placement
    if (thorough || frameTick % 2 === 0) {
      drawFull(source, w0, h0, thorough ? 1400 : 960)
      const fullHit = decodeCanvasWithJsQr(fn)
      if (fullHit) return fullHit
    }

    return null
  }
}

let decoderPromise: Promise<QrDecoder> | null = null

export const getQrDecoder = (): Promise<QrDecoder> => {
  decoderPromise ??= buildDecoder().catch((error: unknown) => {
    decoderPromise = null
    throw error
  })
  return decoderPromise
}

export const loadImage = (file: File): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve(image)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Image could not be loaded'))
    }
    image.src = url
  })
