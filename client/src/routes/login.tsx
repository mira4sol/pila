import { createFileRoute, redirect } from '@tanstack/react-router'
import { AuthPage } from '#/components/auth/auth-page'
import { isSignedIn } from '#/stores/session-store'

export const Route = createFileRoute('/login')({
  beforeLoad: () => {
    if (isSignedIn()) throw redirect({ to: '/', replace: true })
  },
  component: AuthPage,
})
