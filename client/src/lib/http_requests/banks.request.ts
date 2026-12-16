import { http } from '#/lib/http-client'
import type { NgBank, ResolvedNgAccount } from '#/types/api'

/** GET /v1/banks/ng: Nigerian banks with their NIP codes. */
export const listNgBanks = async (): Promise<readonly NgBank[]> =>
  (await http.get<{ country: 'NG'; banks: NgBank[] }>('/banks/ng')).data.banks

/** GET /v1/banks/ng/resolve: the account holder's name for a NUBAN. */
export const resolveNgAccount = async (
  bankCode: string,
  accountNumber: string,
  signal?: AbortSignal,
): Promise<ResolvedNgAccount> =>
  (
    await http.get<ResolvedNgAccount>('/banks/ng/resolve', {
      params: { bankCode, accountNumber },
      signal,
    })
  ).data
