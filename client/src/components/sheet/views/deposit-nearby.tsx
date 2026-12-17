import { useEffect, useMemo, useRef, useState } from 'react'
import { AssetIcon } from '#/components/assets/asset-icon'
import { Button } from '#/components/ui/button'
import { Icon } from '#/components/ui/icon'
import { IconTile } from '#/components/ui/icon-tile'
import { Spinner } from '#/components/ui/spinner'
import { ErrorText, Hint, Lead } from '#/components/ui/typography'
import { toApiAmount, toApiAsset } from '#/lib/api-assets'
import { assetAmount } from '#/lib/assets'
import type {
  NearbyPaymentRequest,
  NearbyTransportMethod,
} from '#/lib/nearby/protocol'
import {
  getNearbyCapabilities,
  startNearbyReceiver,
} from '#/lib/nearby/transport'
import type {
  NearbyCapabilities,
  ReceiverTransportHandle,
} from '#/lib/nearby/transport'
import { settleIncomingNearbyAuth } from '#/stores/actions'
import { useFlowStore } from '#/stores/flow-store'
import { useUserStore } from '#/stores/user-store'

const RECEIVE_METHODS: readonly {
  readonly id: NearbyTransportMethod
  readonly icon: 'bluetooth' | 'nfc'
  readonly title: string
  readonly description: string
}[] = [
  {
    id: 'bluetooth',
    icon: 'bluetooth',
    title: 'Bluetooth',
    description:
      'Broadcast this invoice over Bluetooth so a nearby payer (even offline) can connect and pay.',
  },
  {
    id: 'nfc',
    icon: 'nfc',
    title: 'NFC',
    description:
      'Tap phones together (Android app) or use an NFC tag to share the invoice and settle.',
  },
]

export const DepositNearbyView = () => {
  const deposit = useFlowStore((s) => s.deposit)
  const profile = useUserStore((s) => s.profile)
  const [caps, setCaps] = useState<NearbyCapabilities | null>(null)
  const [activeMethod, setActiveMethod] =
    useState<NearbyTransportMethod | null>(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const handleRef = useRef<ReceiverTransportHandle | null>(null)

  useEffect(() => {
    let mounted = true
    void getNearbyCapabilities().then((next) => {
      if (mounted) setCaps(next)
    })
    return () => {
      mounted = false
      handleRef.current?.stop()
      handleRef.current = null
    }
  }, [])

  const request = useMemo<NearbyPaymentRequest | null>(() => {
    if (!deposit.invoice || !deposit.paymentHash || !profile?.email) return null
    const amt = parseFloat(deposit.amount)
    if (!(amt > 0)) return null
    return {
      v: 1,
      t: 'req',
      h: deposit.paymentHash.toLowerCase(),
      a: toApiAsset(deposit.asset),
      m: toApiAmount(deposit.amount),
      r: profile.email,
      i: deposit.invoice,
      e: Math.floor(deposit.expiresAt / 1000),
    }
  }, [
    deposit.amount,
    deposit.asset,
    deposit.expiresAt,
    deposit.invoice,
    deposit.paymentHash,
    profile?.email,
  ])

  const stopBroadcast = (): void => {
    handleRef.current?.stop()
    handleRef.current = null
    setActiveMethod(null)
    setStatus('')
    setError('')
  }

  const startMethod = async (method: NearbyTransportMethod): Promise<void> => {
    if (!request) {
      setError('Invoice details are missing. Go back and create a new invoice.')
      return
    }
    stopBroadcast()
    setActiveMethod(method)
    setStatus(
      method === 'bluetooth'
        ? 'Starting Bluetooth broadcast…'
        : 'Preparing NFC…',
    )
    const shortTag = (profile?.email.split('@')[0] ?? 'user')
      .replace(/[^a-zA-Z0-9]/g, '')
      .slice(0, 6)
    try {
      handleRef.current = await startNearbyReceiver({
        method,
        request,
        localName: `Pila-${shortTag || 'Pay'}`,
        onStatus: setStatus,
        onAuth: async (auth) => {
          const receipt = await settleIncomingNearbyAuth(auth)
          if (receipt.ok) {
            handleRef.current?.stop()
            handleRef.current = null
          }
          return receipt
        },
        onError: setError,
      })
    } catch (err) {
      setActiveMethod(null)
      setStatus('')
      setError(
        err instanceof Error ? err.message : 'Could not start nearby receiver.',
      )
    }
  }

  const amount = parseFloat(deposit.amount)

  return (
    <>
      <div className="mb-3 flex items-center justify-center gap-2.5">
        <AssetIcon asset={deposit.asset} className="size-7" />
        <b className="text-[22px] font-bold tracking-[-.02em]">
          {assetAmount(amount, deposit.asset)}
        </b>
      </div>

      {activeMethod ? (
        <>
          <div className="my-2 flex flex-col items-center rounded-[22px] border border-ln bg-s2 px-5 py-7 text-center">
            <div className="grid size-16 place-items-center rounded-full bg-acs text-ac">
              <Spinner size="lg" />
            </div>
            <b className="mt-4 block text-[16px] font-bold">
              {activeMethod === 'bluetooth'
                ? 'Waiting for Bluetooth payment'
                : 'Waiting for NFC tap'}
            </b>
            <p className="mt-1.5 mb-0 max-w-[310px] text-[13px] leading-[1.5] text-mu">
              {status}
            </p>
          </div>
          {error ? <ErrorText className="mt-3 mb-0">{error}</ErrorText> : null}
          <Button
            variant="secondary"
            wide
            className="mt-4"
            onClick={stopBroadcast}
          >
            Choose another method
          </Button>
        </>
      ) : (
        <>
          <Lead>How should the payer connect?</Lead>
          <div className="flex flex-col gap-2.5 pt-1">
            {RECEIVE_METHODS.map((item) => {
              const support = caps?.receive[item.id]
              const disabled = support ? !support.supported : false
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={disabled}
                  aria-disabled={disabled || undefined}
                  onClick={() => void startMethod(item.id)}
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
                    <span className="rounded-full bg-s3 px-2.5 py-[3px] text-[11px] font-bold whitespace-nowrap text-mu">
                      {support.label}
                    </span>
                  ) : (
                    <Icon name="chev" className="size-5 text-mu" />
                  )}
                </button>
              )
            })}
          </div>
          {error ? <ErrorText className="mt-3 mb-0">{error}</ErrorText> : null}
          <Hint className="mt-3">
            Stay online on this device. The payer can be completely offline and
            their signed authorization will settle automatically here.
          </Hint>
        </>
      )}
    </>
  )
}
