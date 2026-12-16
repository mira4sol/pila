import { http } from '#/lib/http-client'
import type {
  Offramp,
  OfframpInput,
  OfframpQuote,
  PageParams,
} from '#/types/api'

/** POST /v1/offramps/quote: indicative; the rate is fixed when the cash out is created. */
export const quoteOfframp = async (
  input: OfframpInput,
  signal?: AbortSignal,
): Promise<OfframpQuote> =>
  (await http.post<OfframpQuote>('/offramps/quote', input, { signal })).data

/** POST /v1/offramps: cash out to a bank recipient; poll until completed or failed. */
export const createOfframp = async (
  input: OfframpInput,
  idempotencyKey: string,
): Promise<Offramp> =>
  (
    await http.post<Offramp>('/offramps', input, {
      headers: { 'Idempotency-Key': idempotencyKey },
    })
  ).data

/** GET /v1/offramps/:id */
export const getOfframp = async (id: string): Promise<Offramp> =>
  (await http.get<Offramp>(`/offramps/${encodeURIComponent(id)}`)).data

/** GET /v1/offramps */
export const listOfframps = async (
  params: PageParams = {},
): Promise<readonly Offramp[]> =>
  (await http.get<{ offramps: Offramp[] }>('/offramps', { params })).data
    .offramps
