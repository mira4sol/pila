import type { ApiAssetSymbol } from '#/types/api'

export type NearbyTransportMethod = 'bluetooth' | 'nfc'

/** Custom 128-bit BLE GATT UUIDs derived from ASCII "PILA01..03". */
export const BLE_SERVICE_UUID = 'f050494c-4101-4000-8000-00805f9b34fb'
/** Receiver -> Payer notifications (NearbyPaymentRequest, NearbyPaymentReceipt). */
export const BLE_CHAR_TX_UUID = 'f050494c-4102-4000-8000-00805f9b34fb'
/** Payer -> Receiver writes (hello, NearbyPaymentAuth). */
export const BLE_CHAR_RX_UUID = 'f050494c-4103-4000-8000-00805f9b34fb'

/** Custom ISO-7816 Application ID for Android HCE / iOS CoreNFC ("F0" + "PILA" + "01"). */
export const NFC_AID_HEX = 'F050494C4101'
export const NFC_MIME_REQ = 'application/vnd.pila.req+json'
export const NFC_MIME_AUTH = 'application/vnd.pila.auth+json'

const VALID_API_ASSETS = new Set<ApiAssetSymbol>([
  'CKB',
  'RUSD',
  'SUSD',
  'cWBTC',
])

export type NearbyPaymentRequest = {
  readonly v: 1
  readonly t: 'req'
  /** Invoice payment hash (hex, 0x-prefixed). */
  readonly h: string
  readonly a: ApiAssetSymbol
  /** Exact display amount string (e.g. "12.5"). */
  readonly m: string
  /** Receiver email shown to payer and cryptographically bound in the signature. */
  readonly r: string
  /** Full Fiber invoice string (used for direct online fallback if needed). */
  readonly i: string
  /** Unix timestamp (seconds) when the invoice expires. */
  readonly e: number
}

export type NearbyPaymentAuth = {
  readonly v: 1
  readonly t: 'auth'
  readonly n: string
  readonly u: string
  readonly k: string
  readonly h: string
  readonly a: ApiAssetSymbol
  readonly m: string
  readonly r: string
  readonly iat: number
  readonly exp: number
  /** Base64url-encoded 64-byte IEEE P1363 ECDSA P-256 SHA-256 signature. */
  readonly s: string
}

export type NearbyPaymentReceipt =
  | {
      readonly v: 1
      readonly t: 'rcpt'
      readonly ok: true
      readonly txId: string
      readonly h: string
      readonly a: ApiAssetSymbol
      readonly m: string
      readonly paidAt: number
      readonly proof: string
    }
  | {
      readonly v: 1
      readonly t: 'rcpt'
      readonly ok: false
      readonly h: string
      readonly code: string
      readonly msg: string
    }

export type NearbyHello = { readonly v: 1; readonly t: 'hello' }

export const HELLO_MESSAGE: NearbyHello = { v: 1, t: 'hello' }

/**
 * Canonical string signed by Web Crypto ECDSA P-256 / SHA-256.
 * Must match backend/src/modules/nearby/nearby.crypto.ts byte-for-byte.
 */
export const buildNearbyAuthPreimage = (
  p: Omit<NearbyPaymentAuth, 'v' | 't' | 's'>,
): string =>
  [
    'pila:nearby:v1',
    p.n,
    p.u,
    p.k,
    p.h.toLowerCase(),
    p.a,
    p.m,
    p.r.toLowerCase(),
    String(p.iat),
    String(p.exp),
  ].join('|')

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null

const isApiAsset = (v: unknown): v is ApiAssetSymbol =>
  typeof v === 'string' && VALID_API_ASSETS.has(v as ApiAssetSymbol)

const safeJsonParse = (raw: string): unknown => {
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export const parseNearbyRequest = (
  raw: string,
): NearbyPaymentRequest | null => {
  const data = safeJsonParse(raw)
  if (!isRecord(data)) return null
  if (data.v !== 1 || data.t !== 'req') return null
  if (
    typeof data.h !== 'string' ||
    !/^(0x)?[0-9a-fA-F]{64}$/.test(data.h) ||
    !isApiAsset(data.a) ||
    typeof data.m !== 'string' ||
    !/^(0|[1-9]\d*)(\.\d+)?$/.test(data.m) ||
    typeof data.r !== 'string' ||
    !data.r.includes('@') ||
    typeof data.i !== 'string' ||
    data.i.length === 0 ||
    typeof data.e !== 'number' ||
    !Number.isFinite(data.e)
  ) {
    return null
  }
  return {
    v: 1,
    t: 'req',
    h: data.h.toLowerCase().startsWith('0x')
      ? data.h.toLowerCase()
      : `0x${data.h.toLowerCase()}`,
    a: data.a,
    m: data.m,
    r: data.r.trim(),
    i: data.i.trim(),
    e: Math.floor(data.e),
  }
}

export const parseNearbyAuth = (raw: string): NearbyPaymentAuth | null => {
  const data = safeJsonParse(raw)
  if (!isRecord(data)) return null
  if (data.v !== 1 || data.t !== 'auth') return null
  if (
    typeof data.n !== 'string' ||
    typeof data.u !== 'string' ||
    typeof data.k !== 'string' ||
    typeof data.h !== 'string' ||
    !isApiAsset(data.a) ||
    typeof data.m !== 'string' ||
    typeof data.r !== 'string' ||
    typeof data.iat !== 'number' ||
    typeof data.exp !== 'number' ||
    typeof data.s !== 'string'
  ) {
    return null
  }
  return {
    v: 1,
    t: 'auth',
    n: data.n,
    u: data.u,
    k: data.k,
    h: data.h,
    a: data.a,
    m: data.m,
    r: data.r,
    iat: data.iat,
    exp: data.exp,
    s: data.s,
  }
}

export const parseNearbyReceipt = (
  raw: string,
): NearbyPaymentReceipt | null => {
  const data = safeJsonParse(raw)
  if (!isRecord(data)) return null
  if (data.v !== 1 || data.t !== 'rcpt') return null
  if (data.ok === true) {
    if (
      typeof data.txId !== 'string' ||
      typeof data.h !== 'string' ||
      !isApiAsset(data.a) ||
      typeof data.m !== 'string' ||
      typeof data.paidAt !== 'number' ||
      typeof data.proof !== 'string'
    ) {
      return null
    }
    return {
      v: 1,
      t: 'rcpt',
      ok: true,
      txId: data.txId,
      h: data.h,
      a: data.a,
      m: data.m,
      paidAt: data.paidAt,
      proof: data.proof,
    }
  }
  if (data.ok === false) {
    if (
      typeof data.h !== 'string' ||
      typeof data.code !== 'string' ||
      typeof data.msg !== 'string'
    ) {
      return null
    }
    return {
      v: 1,
      t: 'rcpt',
      ok: false,
      h: data.h,
      code: data.code,
      msg: data.msg,
    }
  }
  return null
}

/* ---------- Chunked Binary Framing (4-byte header: [msgId, seq, total, flags]) ---------- */

const FRAME_HEADER_BYTES = 4
/** Safe default payload per BLE 4.0 notification/write (20 bytes ATT payload - 4 byte header). */
export const DEFAULT_BLE_CHUNK_PAYLOAD = 16
/** Larger payload when higher BLE MTU (e.g. 247) or ISO-DEP APDU is available. */
export const LARGE_CHUNK_PAYLOAD = 180

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

let nextMsgId = 1

export const encodeFrames = (
  message: string,
  maxPayloadBytes = DEFAULT_BLE_CHUNK_PAYLOAD,
): Uint8Array[] => {
  const bytes = textEncoder.encode(message)
  const chunkSize = Math.max(8, Math.min(maxPayloadBytes, 240))
  const total = Math.max(1, Math.ceil(bytes.length / chunkSize))
  if (total > 255) {
    throw new Error('Nearby message exceeds maximum frame count')
  }
  const msgId = nextMsgId
  nextMsgId = (nextMsgId % 254) + 1
  const frames: Uint8Array[] = []
  for (let seq = 0; seq < total; seq++) {
    const start = seq * chunkSize
    const slice = bytes.subarray(start, Math.min(bytes.length, start + chunkSize))
    const frame = new Uint8Array(FRAME_HEADER_BYTES + slice.length)
    frame[0] = msgId
    frame[1] = seq
    frame[2] = total
    frame[3] = 0
    frame.set(slice, FRAME_HEADER_BYTES)
    frames.push(frame)
  }
  return frames
}

export class FrameAssembler {
  private activeMsgId: number | null = null
  private total = 0
  private readonly chunks = new Map<number, Uint8Array>()

  reset(): void {
    this.activeMsgId = null
    this.total = 0
    this.chunks.clear()
  }

  /** Pushes one incoming binary frame; returns the completed UTF-8 string once all chunks arrive. */
  push(frame: Uint8Array): string | null {
    if (frame.length < FRAME_HEADER_BYTES) return null
    const msgId = frame[0]
    const seq = frame[1]
    const total = frame[2]
    if (total === 0 || seq >= total) return null

    if (this.activeMsgId !== msgId) {
      this.activeMsgId = msgId
      this.total = total
      this.chunks.clear()
    } else if (this.total !== total) {
      this.reset()
      return null
    }

    this.chunks.set(seq, frame.slice(FRAME_HEADER_BYTES))
    if (this.chunks.size < this.total) return null

    let totalLen = 0
    for (let i = 0; i < this.total; i++) {
      const part = this.chunks.get(i)
      if (!part) return null
      totalLen += part.length
    }
    const merged = new Uint8Array(totalLen)
    let offset = 0
    for (let i = 0; i < this.total; i++) {
      const part = this.chunks.get(i)!
      merged.set(part, offset)
      offset += part.length
    }
    this.reset()
    return textDecoder.decode(merged)
  }
}

export const toBase64Url = (bytes: Uint8Array): string => {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}
