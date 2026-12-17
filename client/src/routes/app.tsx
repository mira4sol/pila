import { Outlet, createFileRoute, redirect } from '@tanstack/react-router'
import { AppShell } from '#/components/layout/app-shell'
import { isSignedIn } from '#/stores/session-store'

const AppLayout = () => (
  <AppShell>
    <Outlet />
  </AppShell>
)

/** Wallet pages under /app: signed-out visitors go to /login first. */
export const Route = createFileRoute('/app')({
  beforeLoad: () => {
    if (!isSignedIn()) throw redirect({ to: '/login', replace: true })
  },
  component: AppLayout,
})
