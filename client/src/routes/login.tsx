import { createFileRoute, redirect } from '@tanstack/react-router'
import { AuthPage } from '#/components/auth/auth-page'
import { parseAdminRedirect, parsePaymentRedirect } from '#/lib/payment-link'
import { isSignedIn } from '#/stores/session-store'

const LoginRoute = () => {
  const { redirect: redirectTo } = Route.useSearch()
  return <AuthPage redirectTo={redirectTo} />
}

export const Route = createFileRoute('/login')({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => {
    const payment = parsePaymentRedirect(search.redirect)
    if (payment) return { redirect: payment.path }
    const adminPath = parseAdminRedirect(search.redirect)
    if (adminPath) return { redirect: adminPath }
    return {}
  },
  beforeLoad: ({ search }) => {
    if (!isSignedIn()) return
    const target = parsePaymentRedirect(search.redirect)
    if (target) {
      throw redirect({
        to: '/payment/$shortId',
        params: { shortId: target.shortId },
        replace: true,
      })
    }
    const adminPath = parseAdminRedirect(search.redirect)
    if (adminPath) {
      throw redirect({ to: adminPath, replace: true })
    }
    throw redirect({ to: '/app', replace: true })
  },
  component: LoginRoute,
})
