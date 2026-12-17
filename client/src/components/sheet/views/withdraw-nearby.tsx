import { useEffect, useRef, useState } from 'react'
import { Button } from '#/components/ui/button'
import { Icon } from '#/components/ui/icon'
import { IconTile } from '#/components/ui/icon-tile'
import { Spinner } from '#/components/ui/spinner'
import { ErrorText, Hint, Lead, Note } from '#/components/ui/typography'
import { useDeviceKeyStore } from '#/hooks/use-device-key'
import { isNativePlatform } from '#/lib/nearby/native-bridge'
import type { DiscoveredBleDevice } from '#/lib/nearby/native-bridge'
import type { NearbyTransportMethod } from '#/lib/nearby/protocol'
import {
  clearActivePayerSession,
  connectWebBluetoothSession,
  getNearbyCapabilities,
  startNativeBleDiscovery,
  startNfcPayerConnect,
} from '#/lib/nearby/transport'
import type { NearbyCapabilities } from '#/lib/nearby/transport'
import { chooseNearbyMethod, receiveNearbyRequest } from '#/stores/actions'
import { useFlowStore } from '#/stores/flow-store'

type MethodMeta = {
  readonly id: NearbyTransportMethod
  readonly icon: 'bluetooth' | 'nfc'
  readonly title: string
  readonly description: string
}

const NEARBY_METHODS: readonly MethodMeta[] = [
  {
    id: 'bluetooth',
    icon: 'bluetooth',
    title: 'Bluetooth',
    description:
      'Find and connect to a nearby Pila device over Bluetooth Low Energy.',
  },
  {
    id: 'nfc',
    icon: 'nfc',
    title: 'NFC',
    description:
      'Tap phones together or hold near an NFC tag to read the invoice and pay.',
  },
]

const StatusPill = ({
  ready,
  label,
}: {
  readonly ready: boolean
  readonly label: string
}) => (
  <span
    className={
      ready
        ? 'rounded-full bg-[rgba(52,211,153,.14)] px-2.5 py-[3px] text-[11px] font-bold whitespace-nowrap text-gn'
        : 'rounded-full bg-s3 px-2.5 py-[3px] text-[11px] font-bold whitespace-nowrap text-mu'
    }
  >
    {label}
  </span>
)

/** Step 1 of Pay nearby: ask the user whether to pay using Bluetooth or NFC. */
export const WithdrawNearbyPickView = () => {
  const [caps, setCaps] = useState<NearbyCapabilities | null>(null)
  const keyStatus = useDeviceKeyStore((s) => s.status)
  const keyError = useDeviceKeyStore((s) => s.error)
  const online = typeof navigator === 'undefined' ? true : navigator.onLine

  useEffect(() => {
    let active = true
    void getNearbyCapabilities().then((next) => {
      if (active) setCaps(next)
    })
    return () => {
      active = false
    }
  }, [])

  const offlineBlocked = !online && keyStatus !== 'ready'

  return (
    <>
      <Lead>How do you want to connect?</Lead>

      {!isNativePlatform() ? (
        <Note className="mt-0 mb-3 border border-[rgba(245,151,58,.35)] bg-acs text-ac">
          Pay nearby requires the Pila Android or iOS app to work over Bluetooth
          and NFC.
        </Note>
      ) : null}

      <div className="mb-3 rounded-[16px] border border-ln bg-s2 px-3.5 py-3 text-[13px] leading-[1.45]">
        {online ? (
          <div className="flex items-center gap-2.5">
            <span className="size-2 flex-none rounded-full bg-gn" />
            <span className="text-mu">
              {keyStatus === 'ready'
                ? 'Ready for nearby payments (online or offline).'
                : keyStatus === 'enrolling'
                  ? 'Activating this device for offline nearby payments…'
                  : 'Online mode ready. Ask the receiver to open their invoice and tap Receive nearby.'}
            </span>
          </div>
        ) : keyStatus === 'ready' ? (
          <div className="flex items-center gap-2.5">
            <span className="size-2 flex-none rounded-full bg-ac" />
            <span className="text-mu">
              Offline mode active. You will sign on this device and the online
              receiver will settle the payment.
            </span>
          </div>
        ) : (
          <ErrorText className="m-0">
            {keyError ||
              'Connect to the internet once while signed in to activate offline nearby payments on this device.'}
          </ErrorText>
        )}
      </div>

      <div className="flex flex-col gap-2.5 pt-1">
        {NEARBY_METHODS.map((item) => {
          const support = caps?.pay[item.id]
          const disabled =
            offlineBlocked || (support ? !support.supported : false)
          return (
            <button
              key={item.id}
              type="button"
              disabled={disabled}
              aria-disabled={disabled || undefined}
              onClick={() => chooseNearbyMethod(item.id)}
              className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3.5 rounded-[18px] border border-ln bg-s2 p-4 text-left [transition:border-color_.15s] hover:border-[rgba(245,151,58,.6)] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-ln"
            >
              <IconTile icon={item.icon} />
              <span>
                <b className="block font-bold">{item.title}</b>
                <small className="mt-0.5 block text-[13px] leading-[1.45] text-mu">
                  {support && !support.supported
                    ? support.reason
                    : item.description}
                </small>
              </span>
              {support && !support.supported ? (
                <StatusPill ready={false} label={support.label} />
              ) : (
                <Icon name="chev" className="size-5 text-mu" />
              )}
            </button>
          )
        })}
      </div>

      <Hint className="mt-3">
        Ask the person you are paying to open their Deposit invoice and choose
        Receive nearby with the same method.
      </Hint>
    </>
  )
}

const BluetoothConnectPanel = () => {
  const native = isNativePlatform()
  const [scanning, setScanning] = useState(false)
  const [connectingId, setConnectingId] = useState<string | null>(null)
  const [devices, setDevices] = useState<readonly DiscoveredBleDevice[]>([])
  const [error, setError] = useState('')
  const discoveryRef = useRef<Awaited<
    ReturnType<typeof startNativeBleDiscovery>
  > | null>(null)

  useEffect(
    () => () => {
      discoveryRef.current?.stop()
      discoveryRef.current = null
    },
    [],
  )

  const startScan = async (): Promise<void> => {
    setError('')
    if (native) {
      discoveryRef.current?.stop()
      setDevices([])
      setScanning(true)
      try {
        discoveryRef.current = await startNativeBleDiscovery({
          onDevice: (device) => {
            setDevices((prev) =>
              prev.some((d) => d.deviceId === device.deviceId)
                ? prev.map((d) =>
                    d.deviceId === device.deviceId ? device : d,
                  )
                : [...prev, device],
            )
          },
        })
      } catch (err) {
        setScanning(false)
        setError(
          err instanceof Error
            ? err.message
            : 'Could not start Bluetooth scan.',
        )
      }
      return
    }

    // Browser PWA: Web Bluetooth requires a direct user click gesture.
    setScanning(true)
    try {
      const { request, session } = await connectWebBluetoothSession()
      const problem = receiveNearbyRequest(request, session.deviceName)
      if (problem) {
        clearActivePayerSession()
        setError(problem)
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Bluetooth connection failed.',
      )
    } finally {
      setScanning(false)
    }
  }

  const connectNativeDevice = async (
    device: DiscoveredBleDevice,
  ): Promise<void> => {
    if (!discoveryRef.current) return
    setError('')
    setConnectingId(device.deviceId)
    setScanning(false)
    try {
      const { request, session } = await discoveryRef.current.connect(device)
      discoveryRef.current = null
      const problem = receiveNearbyRequest(request, session.deviceName)
      if (problem) {
        clearActivePayerSession()
        setError(problem)
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not read invoice from that device.',
      )
    } finally {
      setConnectingId(null)
    }
  }

  return (
    <>
      <div className="my-2 flex flex-col items-center rounded-[22px] border border-ln bg-s2 px-5 py-7 text-center">
        <div className="grid size-16 place-items-center rounded-full bg-acs text-ac">
          {scanning || connectingId ? (
            <Spinner size="lg" />
          ) : (
            <Icon name="bluetooth" className="size-8" />
          )}
        </div>
        <b className="mt-4 block text-[16px] font-bold">
          {connectingId
            ? 'Reading invoice…'
            : scanning
              ? native
                ? 'Searching for nearby Pila devices…'
                : 'Select the receiver in the Bluetooth picker…'
              : 'Ready to connect via Bluetooth'}
        </b>
        <p className="mt-1 mb-0 max-w-[300px] text-[13px] leading-[1.5] text-mu">
          Make sure Bluetooth is on and the receiver tapped Receive nearby →
          Bluetooth on their invoice.
        </p>
      </div>

      {native && devices.length > 0 ? (
        <div className="mt-3 flex flex-col gap-2">
          {devices.map((device) => (
            <button
              key={device.deviceId}
              type="button"
              disabled={connectingId !== null}
              onClick={() => void connectNativeDevice(device)}
              className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-[16px] border border-ln bg-s2 px-3.5 py-3 text-left [transition:border-color_.15s] hover:border-[rgba(245,151,58,.6)] disabled:opacity-50"
            >
              <IconTile icon="bluetooth" />
              <span>
                <b className="block text-[14px] font-bold">
                  {device.name || 'Pila receiver'}
                </b>
                <small className="block text-[12px] text-mu">
                  Tap to read invoice
                </small>
              </span>
              {connectingId === device.deviceId ? (
                <Spinner size="sm" />
              ) : (
                <Icon name="chev" className="size-5 text-mu" />
              )}
            </button>
          ))}
        </div>
      ) : null}

      {error ? <ErrorText className="mt-3 mb-0">{error}</ErrorText> : null}

      <div className="mt-4">
        <Button
          wide
          disabled={connectingId !== null || (!native && scanning)}
          onClick={() => void startScan()}
        >
          <Icon name="bluetooth" />
          {scanning && native
            ? 'Scan again'
            : scanning
              ? 'Connecting…'
              : 'Scan for nearby device'}
        </Button>
      </div>
    </>
  )
}

const NfcConnectPanel = () => {
  const [listening, setListening] = useState(false)
  const [error, setError] = useState('')
  const abortRef = useRef<AbortController | null>(null)

  const beginListen = async (): Promise<void> => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setError('')
    setListening(true)
    try {
      const { request, session } = await startNfcPayerConnect(controller.signal)
      const problem = receiveNearbyRequest(request, session.deviceName)
      if (problem) {
        clearActivePayerSession()
        setError(problem)
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(
          err instanceof Error ? err.message : 'Could not read via NFC.',
        )
      }
    } finally {
      if (abortRef.current === controller) setListening(false)
    }
  }

  useEffect(() => {
    void beginListen()
    return () => {
      abortRef.current?.abort()
      abortRef.current = null
    }
  }, [])

  return (
    <>
      <div className="my-2 flex flex-col items-center rounded-[22px] border border-ln bg-s2 px-5 py-7 text-center">
        <div className="grid size-16 place-items-center rounded-full bg-acs text-ac">
          {listening ? (
            <Spinner size="lg" />
          ) : (
            <Icon name="nfc" className="size-8" />
          )}
        </div>
        <b className="mt-4 block text-[16px] font-bold">
          {listening ? 'Hold near the receiver’s phone' : 'NFC paused'}
        </b>
        <p className="mt-1 mb-0 max-w-[300px] text-[13px] leading-[1.5] text-mu">
          {isNativePlatform()
            ? 'Touch the back of your phone to the receiver’s phone to read their invoice.'
            : 'Hold the back of your phone against the NFC tag to read the invoice.'}
        </p>
      </div>

      {error ? <ErrorText className="mt-3 mb-0">{error}</ErrorText> : null}

      {!listening ? (
        <div className="mt-4">
          <Button wide onClick={() => void beginListen()}>
            <Icon name="nfc" />
            Try NFC tap again
          </Button>
        </div>
      ) : null}
    </>
  )
}

/** Step 2 of Pay nearby: scan/connect via Bluetooth or wait for an NFC tap. */
export const WithdrawNearbyConnectView = () => {
  const method = useFlowStore((s) => s.withdraw.nearbyMethod)
  if (method === 'nfc') return <NfcConnectPanel />
  return <BluetoothConnectPanel />
}
