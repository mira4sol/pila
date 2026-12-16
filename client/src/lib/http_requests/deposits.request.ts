import { http } from '#/lib/http-client'
import type {
  CreateDepositInput,
  CreatedDeposit,
  Deposit,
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
