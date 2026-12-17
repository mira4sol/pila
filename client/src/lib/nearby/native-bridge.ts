import { Capacitor, registerPlugin } from '@capacitor/core'
import type { PluginListenerHandle } from '@capacitor/core'

export type NativeCapabilities = {
  readonly bleCentral: boolean
  readonly blePeripheral: boolean
  readonly nfcReader: boolean
  readonly nfcHce: boolean
}

export type DiscoveredBleDevice = {
  readonly deviceId: string
  readonly name: string
  readonly rssi?: number
}

export type PilaNearbyPlugin = {
  getCapabilities: () => Promise<NativeCapabilities>

  /* ---- BLE Peripheral (Receiver) ---- */
  startBleAdvertising: (options: {
    readonly requestJson: string
    readonly localName: string
  }) => Promise<void>
  stopBleAdvertising: () => Promise<void>
  sendBleReceipt: (options: { readonly receiptJson: string }) => Promise<void>

  /* ---- BLE Central (Payer) ---- */
  startBleScan: () => Promise<void>
  stopBleScan: () => Promise<void>
  connectBleDevice: (options: { readonly deviceId: string }) => Promise<void>
  sendBleAuth: (options: { readonly authJson: string }) => Promise<void>
  disconnectBle: () => Promise<void>

  /* ---- NFC HCE (Android Receiver) ---- */
  startNfcReceive: (options: { readonly requestJson: string }) => Promise<void>
  setNfcReceipt: (options: { readonly receiptJson: string }) => Promise<void>
  stopNfcReceive: () => Promise<void>

  /* ---- NFC Reader (Android / iOS Payer) ---- */
  startNfcPay: () => Promise<void>
  sendNfcAuth: (options: { readonly authJson: string }) => Promise<void>
  stopNfcPay: () => Promise<void>

  /* ---- Native Events ---- */
  addListener: ((
    eventName: 'bleDeviceFound',
    listener: (device: DiscoveredBleDevice) => void,
  ) => Promise<PluginListenerHandle>) & ((
    eventName: 'bleRequestReceived',
    listener: (event: { readonly requestJson: string }) => void,
  ) => Promise<PluginListenerHandle>) & ((
    eventName: 'bleAuthReceived',
    listener: (event: { readonly authJson: string }) => void,
  ) => Promise<PluginListenerHandle>) & ((
    eventName: 'bleReceiptReceived',
    listener: (event: { readonly receiptJson: string }) => void,
  ) => Promise<PluginListenerHandle>) & ((
    eventName: 'bleDisconnected',
    listener: () => void,
  ) => Promise<PluginListenerHandle>) & ((
    eventName: 'nfcRequestReceived',
    listener: (event: { readonly requestJson: string }) => void,
  ) => Promise<PluginListenerHandle>) & ((
    eventName: 'nfcAuthReceived',
    listener: (event: { readonly authJson: string }) => void,
  ) => Promise<PluginListenerHandle>) & ((
    eventName: 'nfcReceiptReceived',
    listener: (event: { readonly receiptJson: string }) => void,
  ) => Promise<PluginListenerHandle>) & ((
    eventName: 'nfcError',
    listener: (event: { readonly message: string }) => void,
  ) => Promise<PluginListenerHandle>)
}

export const PilaNearby = registerPlugin<PilaNearbyPlugin>('PilaNearby')

export const isNativePlatform = (): boolean => Capacitor.isNativePlatform()

export const getRuntimePlatform = (): 'android' | 'ios' | 'web' => {
  const p = Capacitor.getPlatform()
  if (p === 'android' || p === 'ios') return p
  return 'web'
}
