import { http } from '#/lib/http-client'
import type { KycSession, KycStatusView } from '#/types/api'

/** POST /v1/kyc/session: starts a Dojah verification; open the widget with its referenceId. */
export const createKycSession = async (): Promise<KycSession> =>
  (await http.post<KycSession>('/kyc/session')).data

/** GET /v1/kyc/status */
export const getKycStatus = async (): Promise<KycStatusView> =>
  (await http.get<KycStatusView>('/kyc/status')).data
