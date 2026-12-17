import { http } from '#/lib/http-client'
import type {
  DeviceKey,
  EcPublicKeyJwk,
  NearbySettleResponse,
} from '#/types/api'
import type { NearbyPaymentAuth } from '#/lib/nearby/protocol'

export const registerDeviceKey = async (input: {
  readonly publicKeyJwk: EcPublicKeyJwk
  readonly label: string
}): Promise<DeviceKey> =>
  (await http.post<DeviceKey>('/nearby/device-keys', input)).data

export const listDeviceKeys = async (): Promise<readonly DeviceKey[]> =>
  (await http.get<{ deviceKeys: DeviceKey[] }>('/nearby/device-keys')).data
    .deviceKeys

export const revokeDeviceKey = async (id: string): Promise<void> => {
  await http.delete(`/nearby/device-keys/${encodeURIComponent(id)}`)
}

export const settleNearbyPayment = async (
  auth: NearbyPaymentAuth,
  idempotencyKey: string,
): Promise<NearbySettleResponse> =>
  (
    await http.post<NearbySettleResponse>('/nearby/settle', auth, {
      headers: { 'Idempotency-Key': idempotencyKey },
    })
  ).data
