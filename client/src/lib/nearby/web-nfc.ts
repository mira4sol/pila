import {
  NFC_MIME_AUTH,
  NFC_MIME_REQ,
  parseNearbyAuth,
  parseNearbyRequest,
} from '#/lib/nearby/protocol'
import type {
  NearbyPaymentAuth,
  NearbyPaymentRequest,
} from '#/lib/nearby/protocol'

/* Minimal strict Web NFC DOM typings (Chrome Android). */

type NdefRecordLike = {
  readonly recordType: string
  readonly mediaType?: string
  readonly data?: DataView
}

type NdefReadingEvent = Event & {
  readonly message: { readonly records: readonly NdefRecordLike[] }
}

type NdefReaderInstance = EventTarget & {
  scan: (options?: { readonly signal?: AbortSignal }) => Promise<void>
  write: (
    message: {
      readonly records: readonly {
        readonly recordType: string
        readonly mediaType?: string
        readonly data: BufferSource | string
      }[]
    },
    options?: { readonly signal?: AbortSignal; readonly overwrite?: boolean },
  ) => Promise<void>
}

type NdefReaderConstructor = new () => NdefReaderInstance

const getNdefReaderCtor = (): NdefReaderConstructor | null => {
  if (typeof window === 'undefined') return null
  const win = window as Window & { NDEFReader?: NdefReaderConstructor }
  return win.NDEFReader ?? null
}

export const isWebNfcSupported = (): boolean => getNdefReaderCtor() !== null

const decodeRecordText = (record: NdefRecordLike): string | null => {
  if (!record.data) return null
  return new TextDecoder().decode(
    new Uint8Array(
      record.data.buffer,
      record.data.byteOffset,
      record.data.byteLength,
    ),
  )
}

/** Scans for a Pila NearbyPaymentRequest on an NFC tag (or HCE NDEF emulator). */
export const scanWebNfcRequest = async (
  signal: AbortSignal,
): Promise<NearbyPaymentRequest> => {
  const Ctor = getNdefReaderCtor()
  if (!Ctor) {
    throw new Error(
      'Web NFC is only available on Chrome for Android or inside the Pila mobile app.',
    )
  }
  const reader = new Ctor()
  await reader.scan({ signal })

  return new Promise<NearbyPaymentRequest>((resolve, reject) => {
    const onAbort = () => reject(new Error('NFC scan cancelled.'))
    signal.addEventListener('abort', onAbort, { once: true })

    const onError = () => {
      signal.removeEventListener('abort', onAbort)
      reject(new Error('Could not read the NFC tag. Hold steady and try again.'))
    }

    const onReading = (event: Event) => {
      const reading = event as NdefReadingEvent
      for (const record of reading.message.records) {
        const text = decodeRecordText(record)
        if (!text) continue
        if (
          record.mediaType === NFC_MIME_REQ ||
          record.recordType === 'text' ||
          record.recordType === 'mime'
        ) {
          const parsed = parseNearbyRequest(text)
          if (parsed) {
            signal.removeEventListener('abort', onAbort)
            reader.removeEventListener('reading', onReading)
            reader.removeEventListener('readingerror', onError)
            resolve(parsed)
            return
          }
        }
      }
    }

    reader.addEventListener('reading', onReading)
    reader.addEventListener('readingerror', onError)
  })
}

/** Writes a signed NearbyPaymentAuth to a rewritable NFC tag (offline tag-relay mode). */
export const writeWebNfcAuth = async (
  auth: NearbyPaymentAuth,
  signal?: AbortSignal,
): Promise<void> => {
  const Ctor = getNdefReaderCtor()
  if (!Ctor) {
    throw new Error('Web NFC is not supported on this browser.')
  }
  const reader = new Ctor()
  await reader.write(
    {
      records: [
        {
          recordType: 'mime',
          mediaType: NFC_MIME_AUTH,
          data: new TextEncoder().encode(JSON.stringify(auth)),
        },
      ],
    },
    { signal, overwrite: true },
  )
}

/** Receiver PWA: writes a NearbyPaymentRequest to a rewritable NFC tag. */
export const writeWebNfcRequest = async (
  request: NearbyPaymentRequest,
  signal?: AbortSignal,
): Promise<void> => {
  const Ctor = getNdefReaderCtor()
  if (!Ctor) {
    throw new Error('Web NFC is not supported on this browser.')
  }
  const reader = new Ctor()
  await reader.write(
    {
      records: [
        {
          recordType: 'mime',
          mediaType: NFC_MIME_REQ,
          data: new TextEncoder().encode(JSON.stringify(request)),
        },
      ],
    },
    { signal, overwrite: true },
  )
}

/** Receiver PWA: scans an NFC tag to collect an offline payer's signed NearbyPaymentAuth. */
export const scanWebNfcAuth = async (
  signal: AbortSignal,
): Promise<NearbyPaymentAuth> => {
  const Ctor = getNdefReaderCtor()
  if (!Ctor) {
    throw new Error('Web NFC is not supported on this browser.')
  }
  const reader = new Ctor()
  await reader.scan({ signal })

  return new Promise<NearbyPaymentAuth>((resolve, reject) => {
    const onAbort = () => reject(new Error('NFC scan cancelled.'))
    signal.addEventListener('abort', onAbort, { once: true })

    const onError = () => {
      signal.removeEventListener('abort', onAbort)
      reject(new Error('Could not read the NFC tag. Try tapping again.'))
    }

    const onReading = (event: Event) => {
      const reading = event as NdefReadingEvent
      for (const record of reading.message.records) {
        const text = decodeRecordText(record)
        if (!text) continue
        if (
          record.mediaType === NFC_MIME_AUTH ||
          record.recordType === 'mime'
        ) {
          const parsed = parseNearbyAuth(text)
          if (parsed) {
            signal.removeEventListener('abort', onAbort)
            reader.removeEventListener('reading', onReading)
            reader.removeEventListener('readingerror', onError)
            resolve(parsed)
            return
          }
        }
      }
    }

    reader.addEventListener('reading', onReading)
    reader.addEventListener('readingerror', onError)
  })
}
