import type { PluginListenerHandle } from '@capacitor/core'
import {
  PilaNearby,
  getRuntimePlatform,
  isNativePlatform,
} from '#/lib/nearby/native-bridge'
import type { DiscoveredBleDevice } from '#/lib/nearby/native-bridge'
import {
  parseNearbyAuth,
  parseNearbyReceipt,
  parseNearbyRequest,
} from '#/lib/nearby/protocol'
import type {
  NearbyPaymentAuth,
  NearbyPaymentReceipt,
  NearbyPaymentRequest,
  NearbyTransportMethod,
} from '#/lib/nearby/protocol'
import {
  connectWebBluetoothPayer,
  isWebBluetoothSupported,
} from '#/lib/nearby/web-bluetooth'
import type { WebBluetoothPayerConnection } from '#/lib/nearby/web-bluetooth'
import {
  isWebNfcSupported,
  scanWebNfcAuth,
  scanWebNfcRequest,
  writeWebNfcAuth,
  writeWebNfcRequest,
} from '#/lib/nearby/web-nfc'

export type TransportSupport = {
  readonly supported: boolean
  readonly label: string
  readonly reason: string
}

export type NearbyCapabilities = {
  readonly runtime: 'android' | 'ios' | 'web'
  readonly pay: Record<NearbyTransportMethod, TransportSupport>
  readonly receive: Record<NearbyTransportMethod, TransportSupport>
}

export const getNearbyCapabilities = async (): Promise<NearbyCapabilities> => {
  const runtime = getRuntimePlatform()
  if (isNativePlatform()) {
    try {
      const native = await PilaNearby.getCapabilities()
      return {
        runtime,
        pay: {
          bluetooth: {
            supported: native.bleCentral,
            label: native.bleCentral ? 'Ready' : 'Unavailable',
            reason: native.bleCentral
              ? ''
              : 'Bluetooth is unavailable on this device.',
          },
          nfc: {
            supported: native.nfcReader,
            label: native.nfcReader ? 'Ready' : 'Unavailable',
            reason: native.nfcReader
              ? ''
              : 'NFC is unavailable or turned off in device settings.',
          },
        },
        receive: {
          bluetooth: {
            supported: native.blePeripheral,
            label: native.blePeripheral ? 'Ready' : 'Unavailable',
            reason: native.blePeripheral
              ? ''
              : 'Bluetooth advertising is unavailable on this device.',
          },
          nfc: {
            supported: native.nfcHce,
            label: native.nfcHce
              ? 'Ready'
              : runtime === 'ios'
                ? 'Use Bluetooth'
                : 'Unavailable',
            reason: native.nfcHce
              ? ''
              : runtime === 'ios'
                ? 'iOS restricts phone-to-phone NFC card emulation. Use Bluetooth to receive nearby on iPhone.'
                : 'NFC Host Card Emulation is unavailable on this device.',
          },
        },
      }
    } catch {
      // Fall through to platform defaults if native check rejects.
    }
  }

  const webBt = isWebBluetoothSupported()
  const webNfc = isWebNfcSupported()

  return {
    runtime: 'web',
    pay: {
      bluetooth: {
        supported: webBt,
        label: webBt ? 'Ready' : 'Mobile app / Chrome',
        reason: webBt
          ? ''
          : 'Web Bluetooth requires Chrome on Android/Desktop, or the installed Pila mobile app.',
      },
      nfc: {
        supported: webNfc,
        label: webNfc ? 'Ready' : 'Android Chrome / App',
        reason: webNfc
          ? ''
          : 'Web NFC requires Chrome on Android, or the installed Pila mobile app.',
      },
    },
    receive: {
      bluetooth: {
        supported: false,
        label: 'Mobile app required',
        reason:
          'Browsers cannot advertise as a Bluetooth peripheral. Install the Pila Android or iOS app to broadcast over Bluetooth.',
      },
      nfc: {
        supported: webNfc,
        label: webNfc ? 'NFC Tag Relay' : 'Android app / Chrome',
        reason: webNfc
          ? 'Writes the invoice to a rewritable NFC tag and collects the offline payer signature from the same tag.'
          : 'Phone-to-phone NFC receiving requires the Pila Android app (or Chrome on Android with an NFC tag).',
      },
    },
  }
}

/* ---------- Active Payer Session (shared across connect -> review -> confirm) ---------- */

export type PayerTransportSession = {
  readonly method: NearbyTransportMethod
  readonly mode: 'native-ble' | 'web-ble' | 'native-nfc' | 'web-nfc'
  readonly deviceName: string
  /** Sends signed auth over the live link and returns settlement receipt (or null for tag-relay handoff). */
  sendAuth: (auth: NearbyPaymentAuth) => Promise<NearbyPaymentReceipt | null>
  dispose: () => void
}

let activePayerSession: PayerTransportSession | null = null

export const getActivePayerSession = (): PayerTransportSession | null =>
  activePayerSession

export const clearActivePayerSession = (): void => {
  activePayerSession?.dispose()
  activePayerSession = null
}

/** Native Capacitor BLE scan controller (discovers nearby advertising Pila receivers). */
export const startNativeBleDiscovery = async (callbacks: {
  readonly onDevice: (device: DiscoveredBleDevice) => void
}): Promise<{
  readonly connect: (
    device: DiscoveredBleDevice,
  ) => Promise<{
    readonly request: NearbyPaymentRequest
    readonly session: PayerTransportSession
  }>
  readonly stop: () => void
}> => {
  const handles: PluginListenerHandle[] = []
  const foundHandle = await PilaNearby.addListener('bleDeviceFound', (device) => {
    callbacks.onDevice(device)
  })
  handles.push(foundHandle)
  await PilaNearby.startBleScan()

  const stop = (): void => {
    for (const h of handles) void h.remove()
    handles.length = 0
    void PilaNearby.stopBleScan().catch(() => undefined)
  }

  const connect = async (device: DiscoveredBleDevice) => {
    stop()
    const requestPromise = new Promise<NearbyPaymentRequest>(
      (resolve, reject) => {
        let settled = false
        let reqHandle: PluginListenerHandle | null = null
        let discHandle: PluginListenerHandle | null = null
        const cleanup = () => {
          void reqHandle?.remove()
          void discHandle?.remove()
        }
        const timer = setTimeout(() => {
          if (settled) return
          settled = true
          cleanup()
          reject(new Error('Timed out reading invoice from nearby device.'))
        }, 15_000)

        void PilaNearby.addListener('bleRequestReceived', ({ requestJson }) => {
          if (settled) return
          const req = parseNearbyRequest(requestJson)
          settled = true
          clearTimeout(timer)
          cleanup()
          if (!req) {
            reject(new Error('Nearby device sent an invalid payment request.'))
            return
          }
          resolve(req)
        }).then((h) => {
          reqHandle = h
        })

        void PilaNearby.addListener('bleDisconnected', () => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          cleanup()
          reject(new Error('Bluetooth device disconnected before sending invoice.'))
        }).then((h) => {
          discHandle = h
        })
      },
    )

    await PilaNearby.connectBleDevice({ deviceId: device.deviceId })
    const request = await requestPromise

    const session: PayerTransportSession = {
      method: 'bluetooth',
      mode: 'native-ble',
      deviceName: device.name || 'Nearby Pila device',
      sendAuth: (auth) =>
        new Promise<NearbyPaymentReceipt>((resolve, reject) => {
          let settled = false
          let rcptHandle: PluginListenerHandle | null = null
          let discHandle: PluginListenerHandle | null = null
          const cleanup = () => {
            void rcptHandle?.remove()
            void discHandle?.remove()
          }
          const timer = setTimeout(() => {
            if (settled) return
            settled = true
            cleanup()
            reject(new Error('Timed out waiting for settlement confirmation.'))
          }, 30_000)

          void PilaNearby.addListener(
            'bleReceiptReceived',
            ({ receiptJson }) => {
              if (settled) return
              const receipt = parseNearbyReceipt(receiptJson)
              settled = true
              clearTimeout(timer)
              cleanup()
              if (!receipt) {
                reject(new Error('Received an unreadable payment receipt.'))
                return
              }
              resolve(receipt)
            },
          ).then((h) => {
            rcptHandle = h
          })

          void PilaNearby.addListener('bleDisconnected', () => {
            if (settled) return
            settled = true
            clearTimeout(timer)
            cleanup()
            reject(
              new Error(
                'Bluetooth disconnected before receipt arrived. Check activity when back online.',
              ),
            )
          }).then((h) => {
            discHandle = h
          })

          void PilaNearby.sendBleAuth({ authJson: JSON.stringify(auth) }).catch(
            (err: unknown) => {
              if (settled) return
              settled = true
              clearTimeout(timer)
              cleanup()
              reject(err instanceof Error ? err : new Error(String(err)))
            },
          )
        }),
      dispose: () => {
        void PilaNearby.disconnectBle().catch(() => undefined)
      },
    }

    clearActivePayerSession()
    activePayerSession = session
    return { request, session }
  }

  return { connect, stop }
}

/** Browser PWA Web Bluetooth payer connect (opens browser picker on user gesture). */
export const connectWebBluetoothSession = async (): Promise<{
  readonly request: NearbyPaymentRequest
  readonly session: PayerTransportSession
}> => {
  const conn: WebBluetoothPayerConnection = await connectWebBluetoothPayer()
  const session: PayerTransportSession = {
    method: 'bluetooth',
    mode: 'web-ble',
    deviceName: conn.deviceName,
    sendAuth: (auth) => conn.sendAuthAndAwaitReceipt(auth),
    dispose: () => conn.disconnect(),
  }
  clearActivePayerSession()
  activePayerSession = session
  return { request: conn.request, session }
}

/** Payer NFC connect (Native ISO-DEP HCE reader in Capacitor, or Web NFC NDEF tag in Chrome Android). */
export const startNfcPayerConnect = async (
  signal: AbortSignal,
): Promise<{
  readonly request: NearbyPaymentRequest
  readonly session: PayerTransportSession
}> => {
  if (isNativePlatform()) {
    const request = await new Promise<NearbyPaymentRequest>((resolve, reject) => {
      let settled = false
      let reqHandle: PluginListenerHandle | null = null
      let errHandle: PluginListenerHandle | null = null
      const cleanup = () => {
        void reqHandle?.remove()
        void errHandle?.remove()
        signal.removeEventListener('abort', onAbort)
      }
      const onAbort = () => {
        if (settled) return
        settled = true
        cleanup()
        void PilaNearby.stopNfcPay().catch(() => undefined)
        reject(new Error('NFC tap cancelled.'))
      }
      signal.addEventListener('abort', onAbort, { once: true })

      void PilaNearby.addListener('nfcRequestReceived', ({ requestJson }) => {
        if (settled) return
        const parsed = parseNearbyRequest(requestJson)
        settled = true
        cleanup()
        if (!parsed) {
          reject(new Error('NFC device sent an invalid payment request.'))
          return
        }
        resolve(parsed)
      }).then((h) => {
        reqHandle = h
      })

      void PilaNearby.addListener('nfcError', ({ message }) => {
        if (settled) return
        settled = true
        cleanup()
        reject(new Error(message || 'NFC read failed.'))
      }).then((h) => {
        errHandle = h
      })

      void PilaNearby.startNfcPay().catch((err: unknown) => {
        if (settled) return
        settled = true
        cleanup()
        reject(err instanceof Error ? err : new Error(String(err)))
      })
    })

    const session: PayerTransportSession = {
      method: 'nfc',
      mode: 'native-nfc',
      deviceName: 'NFC device',
      sendAuth: (auth) =>
        new Promise<NearbyPaymentReceipt>((resolve, reject) => {
          let settled = false
          let rcptHandle: PluginListenerHandle | null = null
          let errHandle: PluginListenerHandle | null = null
          const cleanup = () => {
            void rcptHandle?.remove()
            void errHandle?.remove()
          }
          const timer = setTimeout(() => {
            if (settled) return
            settled = true
            cleanup()
            reject(new Error('Timed out waiting for NFC tap confirmation.'))
          }, 45_000)

          void PilaNearby.addListener(
            'nfcReceiptReceived',
            ({ receiptJson }) => {
              if (settled) return
              const receipt = parseNearbyReceipt(receiptJson)
              settled = true
              clearTimeout(timer)
              cleanup()
              if (!receipt) {
                reject(new Error('Unreadable NFC payment receipt.'))
                return
              }
              resolve(receipt)
            },
          ).then((h) => {
            rcptHandle = h
          })

          void PilaNearby.addListener('nfcError', ({ message }) => {
            if (settled) return
            settled = true
            clearTimeout(timer)
            cleanup()
            reject(new Error(message || 'NFC payment failed.'))
          }).then((h) => {
            errHandle = h
          })

          void PilaNearby.sendNfcAuth({ authJson: JSON.stringify(auth) }).catch(
            (err: unknown) => {
              if (settled) return
              settled = true
              clearTimeout(timer)
              cleanup()
              reject(err instanceof Error ? err : new Error(String(err)))
            },
          )
        }),
      dispose: () => {
        void PilaNearby.stopNfcPay().catch(() => undefined)
      },
    }

    clearActivePayerSession()
    activePayerSession = session
    return { request, session }
  }

  // Web NFC (Chrome Android) tag relay
  const request = await scanWebNfcRequest(signal)
  const session: PayerTransportSession = {
    method: 'nfc',
    mode: 'web-nfc',
    deviceName: 'NFC tag',
    sendAuth: async (auth) => {
      await writeWebNfcAuth(auth)
      return null // Tag relay: receiver taps the same tag to settle.
    },
    dispose: () => undefined,
  }
  clearActivePayerSession()
  activePayerSession = session
  return { request, session }
}

/* ---------- Receiver Session (Broadcasts invoice & settles incoming auth) ---------- */

export type ReceiverTransportHandle = {
  readonly stop: () => void
}

export const startNearbyReceiver = async (options: {
  readonly method: NearbyTransportMethod
  readonly request: NearbyPaymentRequest
  readonly localName: string
  readonly onStatus: (message: string) => void
  readonly onAuth: (auth: NearbyPaymentAuth) => Promise<NearbyPaymentReceipt>
  readonly onError: (message: string) => void
}): Promise<ReceiverTransportHandle> => {
  const { method, request, localName, onStatus, onAuth, onError } = options
  const requestJson = JSON.stringify(request)

  if (isNativePlatform()) {
    const handles: PluginListenerHandle[] = []
    let stopped = false

    const handleIncomingAuth = async (
      authJson: string,
      sendReceipt: (receiptJson: string) => Promise<void>,
    ) => {
      if (stopped) return
      const auth = parseNearbyAuth(authJson)
      if (!auth) {
        const failReceipt: NearbyPaymentReceipt = {
          v: 1,
          t: 'rcpt',
          ok: false,
          h: request.h,
          code: 'INVALID_AUTH',
          msg: 'Payer sent an unreadable authorization.',
        }
        await sendReceipt(JSON.stringify(failReceipt)).catch(() => undefined)
        onError('Received an invalid payment authorization from nearby device.')
        return
      }
      onStatus('Authorization received — settling payment…')
      const receipt = await onAuth(auth)
      await sendReceipt(JSON.stringify(receipt)).catch(() => undefined)
    }

    if (method === 'bluetooth') {
      const authHandle = await PilaNearby.addListener(
        'bleAuthReceived',
        ({ authJson }) => {
          void handleIncomingAuth(authJson, (receiptJson) =>
            PilaNearby.sendBleReceipt({ receiptJson }),
          )
        },
      )
      handles.push(authHandle)
      await PilaNearby.startBleAdvertising({ requestJson, localName })
      onStatus('Broadcasting over Bluetooth. Ask the payer to scan nearby.')

      return {
        stop: () => {
          stopped = true
          for (const h of handles) void h.remove()
          void PilaNearby.stopBleAdvertising().catch(() => undefined)
        },
      }
    }

    // Native Android NFC HCE
    const authHandle = await PilaNearby.addListener(
      'nfcAuthReceived',
      ({ authJson }) => {
        void handleIncomingAuth(authJson, (receiptJson) =>
          PilaNearby.setNfcReceipt({ receiptJson }),
        )
      },
    )
    const errHandle = await PilaNearby.addListener('nfcError', ({ message }) => {
      onError(message)
    })
    handles.push(authHandle, errHandle)
    await PilaNearby.startNfcReceive({ requestJson })
    onStatus('Ready for tap. Hold the payer’s phone against the back of yours.')

    return {
      stop: () => {
        stopped = true
        for (const h of handles) void h.remove()
        void PilaNearby.stopNfcReceive().catch(() => undefined)
      },
    }
  }

  // Browser PWA Receiver
  if (method === 'bluetooth') {
    throw new Error(
      'Bluetooth broadcasting requires the Pila mobile app (browsers cannot act as a Bluetooth peripheral).',
    )
  }

  // Chrome Android PWA Web NFC tag relay: write request -> scan for payer's auth
  const controller = new AbortController()
  onStatus('Tap a rewritable NFC tag to load this invoice…')
  void (async () => {
    try {
      await writeWebNfcRequest(request, controller.signal)
      onStatus(
        'Invoice written to tag. Ask the payer to tap it, then tap the tag again to collect payment.',
      )
      const auth = await scanWebNfcAuth(controller.signal)
      onStatus('Authorization read from tag — settling payment…')
      await onAuth(auth)
    } catch (err) {
      if (!controller.signal.aborted) {
        onError(
          err instanceof Error ? err.message : 'NFC tag exchange failed.',
        )
      }
    }
  })()

  return {
    stop: () => controller.abort(),
  }
}
