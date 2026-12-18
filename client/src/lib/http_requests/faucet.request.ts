import { http } from '#/lib/http-client'
import type {
  FaucetAssetSymbol,
  FaucetClaim,
  FaucetClaimResponse,
  FaucetStatus,
  PageParams,
} from '#/types/api'

/** GET /v1/faucet: testnet faucet availability and cooldown timers per asset. */
export const getFaucetStatus = async (): Promise<FaucetStatus> =>
  (await http.get<FaucetStatus>('/faucet')).data

/** POST /v1/faucet/claim: credit testnet CKB or SUSD to the user's ledger balance. */
export const claimFaucet = async (
  asset: FaucetAssetSymbol,
  idempotencyKey: string,
): Promise<FaucetClaimResponse> =>
  (
    await http.post<FaucetClaimResponse>(
      '/faucet/claim',
      { asset },
      { headers: { 'Idempotency-Key': idempotencyKey } },
    )
  ).data

/** GET /v1/faucet/claims: user's faucet claim history, newest first. */
export const listFaucetClaims = async (
  params: PageParams = {},
): Promise<readonly FaucetClaim[]> =>
  (await http.get<{ claims: FaucetClaim[] }>('/faucet/claims', { params })).data
    .claims

/** GET /v1/faucet/claims/:id */
export const getFaucetClaim = async (id: string): Promise<FaucetClaim> =>
  (await http.get<FaucetClaim>(`/faucet/claims/${encodeURIComponent(id)}`)).data
