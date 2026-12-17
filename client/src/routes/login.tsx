import { createFileRoute, redirect } from '@tanstack/react-router'
import { AuthPage } from '#/components/auth/auth-page'
import { parsePaymentRedirect } from '#/lib/payment-link'
import { isSignedIn } from '#/stores/session-store'

const LoginRoute = () => {
  const { redirect: redirectTo } = Route.useSearch()
  return <AuthPage redirectTo={redirectTo} />
}

export const Route = createFileRoute('/login')({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => {
    const parsed = parsePaymentRedirect(search.redirect)
    return parsed ? { redirect: parsed.path } : {}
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
    throw redirect({ to: '/', replace: true })
  },
  component: LoginRoute,
})
