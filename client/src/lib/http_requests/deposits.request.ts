import { http } from '#/lib/http-client'
import type {
  CreateDepositInput,
  CreatedDeposit,
  Deposit,
  L1Deposit,
  L1DepositAddress,
  PageParams,
} from '#/types/api'

/** POST /v1/deposits: creates a Fiber invoice to get paid. Needs KYC. */
export const createDeposit = async (
  input: CreateDepositInput,
  idempotencyKey: string,
): Promise<CreatedDeposit> =>
  (
    await http.post<CreatedDeposit>('/deposits', input, {
      headers: { 'Idempotency-Key': idempotencyKey },
    })
  ).data

/** GET /v1/deposits/:id */
export const getDeposit = async (id: string): Promise<Deposit> =>
  (await http.get<Deposit>(`/deposits/${encodeURIComponent(id)}`)).data

/** GET /v1/deposits: the user's invoices, newest first. */
export const listDeposits = async (
  params: PageParams = {},
): Promise<readonly Deposit[]> =>
  (await http.get<{ deposits: Deposit[] }>('/deposits', { params })).data
    .deposits

/** GET /v1/deposits/l1/address: the user's own CKB testnet deposit address (created on first call). */
export const getL1DepositAddress = async (): Promise<L1DepositAddress> =>
  (await http.get<L1DepositAddress>('/deposits/l1/address')).data

/** GET /v1/deposits/l1: deposits seen at that address, newest first. */
export const listL1Deposits = async (
  params: PageParams = {},
): Promise<readonly L1Deposit[]> =>
  (await http.get<{ deposits: L1Deposit[] }>('/deposits/l1', { params })).data
    .deposits

/** GET /v1/deposits/l1/:id */
export const getL1Deposit = async (id: string): Promise<L1Deposit> =>
  (await http.get<L1Deposit>(`/deposits/l1/${encodeURIComponent(id)}`)).data
