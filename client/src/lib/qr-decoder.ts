/** Reads a QR code from a video frame or image; resolves null when none is found. */
export type QrDecoder = (
  source: HTMLVideoElement | HTMLImageElement,
) => Promise<string | null>

type DetectedBarcode = { readonly rawValue: string }

type BarcodeDetectorInstance = {
  detect: (source: CanvasImageSource) => Promise<DetectedBarcode[]>
}

type BarcodeDetectorConstructor = {
  new (options: { formats: string[] }): BarcodeDetectorInstance
  getSupportedFormats: () => Promise<string[]>
}

const nativeDetector = async (): Promise<QrDecoder | null> => {
  const Detector = (window as { BarcodeDetector?: BarcodeDetectorConstructor })
    .BarcodeDetector
  if (!Detector) return null
  try {
    const formats = await Detector.getSupportedFormats()
    if (!formats.includes('qr_code')) return null
    const detector = new Detector({ formats: ['qr_code'] })
    return async (source) => {
      const found = await detector.detect(source)
      return found.length ? found[0].rawValue : null
    }
  } catch {
    return null
  }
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

/** jsQR fallback, loaded only when the browser has no BarcodeDetector. */
const jsQrDecoder = async (): Promise<QrDecoder> => {
  const { default: jsQR } = await import('jsqr')
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas is not available')
  return async (source) => {
    const [w0, h0] = sourceSize(source)
    if (!w0 || !h0) return null
    const k = Math.min(1, 1000 / Math.max(w0, h0))
    canvas.width = Math.round(w0 * k)
    canvas.height = Math.round(h0 * k)
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const result = jsQR(image.data, canvas.width, canvas.height, {
      inversionAttempts: 'attemptBoth',
    })
    return result ? result.data : null
  }
}

let decoderPromise: Promise<QrDecoder> | null = null

export const getQrDecoder = (): Promise<QrDecoder> => {
  decoderPromise ??= nativeDetector()
    .then((native) => native ?? jsQrDecoder())
    .catch((error: unknown) => {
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
