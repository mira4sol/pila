import { http } from '#/lib/http-client'
import type { Rates } from '#/types/api'

/** GET /v1/rates: USD→NGN and each asset's USD/NGN price. Public. */
export const getRates = async (): Promise<Rates> =>
  (await http.get<Rates>('/rates')).data
