import { createFileRoute } from '@tanstack/react-router'
import { PaymentLinkPage } from '#/components/payment-link/payment-link-page'

const PaymentRoute = () => {
  const { shortId } = Route.useParams()
  return <PaymentLinkPage shortId={shortId} />
}

/** Public checkout page for a shareable Fiber payment link (`/payment/:shortId`). */
export const Route = createFileRoute('/payment/$shortId')({
  component: PaymentRoute,
})
