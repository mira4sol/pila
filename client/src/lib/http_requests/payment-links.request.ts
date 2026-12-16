import { http } from '#/lib/http-client'
import type { PaymentLink } from '#/types/api'

/** GET /v1/payment-links/:shortId: public view of a deposit invoice. */
export const getPaymentLink = async (shortId: string): Promise<PaymentLink> =>
  (await http.get<PaymentLink>(`/payment-links/${encodeURIComponent(shortId)}`))
    .data
