import {
  BLE_CHAR_RX_UUID,
  BLE_CHAR_TX_UUID,
  BLE_SERVICE_UUID,
  DEFAULT_BLE_CHUNK_PAYLOAD,
  FrameAssembler,
  HELLO_MESSAGE,
  encodeFrames,
  parseNearbyReceipt,
  parseNearbyRequest,
} from '#/lib/nearby/protocol'
import type {
  NearbyPaymentAuth,
  NearbyPaymentReceipt,
  NearbyPaymentRequest,
} from '#/lib/nearby/protocol'

/* Minimal strict Web Bluetooth DOM typings (not in standard lib.dom.d.ts). */

type WebBluetoothCharacteristic = EventTarget & {
  readonly value: DataView | null
  startNotifications: () => Promise<WebBluetoothCharacteristic>
  stopNotifications: () => Promise<WebBluetoothCharacteristic>
  writeValueWithResponse?: (value: BufferSource) => Promise<void>
  writeValue: (value: BufferSource) => Promise<void>
}

type WebBluetoothService = {
  getCharacteristic: (uuid: string) => Promise<WebBluetoothCharacteristic>
}

type WebBluetoothGattServer = {
  readonly connected: boolean
  connect: () => Promise<WebBluetoothGattServer>
  disconnect: () => void
  getPrimaryService: (uuid: string) => Promise<WebBluetoothService>
}

type WebBluetoothDevice = EventTarget & {
  readonly id: string
  readonly name?: string
  readonly gatt?: WebBluetoothGattServer
}

type WebBluetoothApi = {
  requestDevice: (options: {
    readonly filters: readonly { readonly services: readonly string[] }[]
  }) => Promise<WebBluetoothDevice>
}

const getWebBluetooth = (): WebBluetoothApi | null => {
  if (typeof navigator === 'undefined') return null
  const nav = navigator as Navigator & { bluetooth?: WebBluetoothApi }
  return nav.bluetooth ?? null
}

export const isWebBluetoothSupported = (): boolean =>
  getWebBluetooth() !== null

const writeCharacteristic = async (
  char: WebBluetoothCharacteristic,
  bytes: Uint8Array,
): Promise<void> => {
  const buf = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer
  if (typeof char.writeValueWithResponse === 'function') {
    await char.writeValueWithResponse(buf)
  } else {
    await char.writeValue(buf)
  }
}

export type WebBluetoothPayerConnection = {
  readonly deviceName: string
  readonly request: NearbyPaymentRequest
  sendAuthAndAwaitReceipt: (
    auth: NearbyPaymentAuth,
    timeoutMs?: number,
  ) => Promise<NearbyPaymentReceipt>
  disconnect: () => void
}

/**
 * Opens the browser's Web Bluetooth device picker filtered to Pila's GATT service,
 * connects, requests the receiver's invoice, and keeps the GATT link open until
 * the payer confirms and receives the settlement receipt.
 */
export const connectWebBluetoothPayer = async (
  timeoutMs = 20_000,
): Promise<WebBluetoothPayerConnection> => {
  const bt = getWebBluetooth()
  if (!bt) {
    throw new Error(
      'Bluetooth is not supported in this browser. Use Chrome on Android/Desktop or the Pila mobile app.',
    )
  }

  let device: WebBluetoothDevice
  try {
    device = await bt.requestDevice({
      filters: [{ services: [BLE_SERVICE_UUID] }],
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'NotFoundError') {
      throw new Error('No nearby Pila device selected.')
    }
    throw err
  }

  const gatt = device.gatt
  if (!gatt) throw new Error('Selected device does not support Bluetooth GATT.')

  const server = await gatt.connect()
  const service = await server.getPrimaryService(BLE_SERVICE_UUID)
  const txChar = await service.getCharacteristic(BLE_CHAR_TX_UUID)
  const rxChar = await service.getCharacteristic(BLE_CHAR_RX_UUID)

  const assembler = new FrameAssembler()
  const messageWaiters: Array<(msg: string) => void> = []
  const bufferedMessages: string[] = []

  const onNotify = (event: Event): void => {
    const target = event.target as WebBluetoothCharacteristic | null
    const dv = target?.value
    if (!dv) return
    const bytes = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength)
    const assembled = assembler.push(bytes)
    if (!assembled) return
    const waiter = messageWaiters.shift()
    if (waiter) waiter(assembled)
    else bufferedMessages.push(assembled)
  }

  txChar.addEventListener('characteristicvaluechanged', onNotify)
  await txChar.startNotifications()

  const nextMessage = (ms: number): Promise<string> => {
    const queued = bufferedMessages.shift()
    if (queued !== undefined) return Promise.resolve(queued)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = messageWaiters.indexOf(onMsg)
        if (idx >= 0) messageWaiters.splice(idx, 1)
        reject(new Error('Timed out waiting for response from nearby device.'))
      }, ms)
      const onMsg = (msg: string) => {
        clearTimeout(timer)
        resolve(msg)
      }
      messageWaiters.push(onMsg)
    })
  }

  const disconnect = (): void => {
    txChar.removeEventListener('characteristicvaluechanged', onNotify)
    void txChar.stopNotifications().catch(() => undefined)
    if (server.connected) server.disconnect()
  }

  try {
    for (const frame of encodeFrames(
      JSON.stringify(HELLO_MESSAGE),
      DEFAULT_BLE_CHUNK_PAYLOAD,
    )) {
      await writeCharacteristic(rxChar, frame)
    }

    const rawReq = await nextMessage(timeoutMs)
    const request = parseNearbyRequest(rawReq)
    if (!request) {
      throw new Error('Nearby device sent an invalid payment request.')
    }

    return {
      deviceName: device.name || 'Nearby Pila device',
      request,
      sendAuthAndAwaitReceipt: async (auth, receiptTimeoutMs = 30_000) => {
        if (!server.connected) {
          throw new Error('Bluetooth connection was lost before sending.')
        }
        const frames = encodeFrames(
          JSON.stringify(auth),
          DEFAULT_BLE_CHUNK_PAYLOAD,
        )
        for (const frame of frames) {
          await writeCharacteristic(rxChar, frame)
        }
        const rawReceipt = await nextMessage(receiptTimeoutMs)
        const receipt = parseNearbyReceipt(rawReceipt)
        if (!receipt) {
          throw new Error('Nearby device returned an unreadable receipt.')
        }
        return receipt
      },
      disconnect,
    }
  } catch (err) {
    disconnect()
    throw err
  }
}
