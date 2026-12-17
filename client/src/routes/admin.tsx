import {
  Outlet,
  createFileRoute,
  redirect,
  useNavigate,
} from '@tanstack/react-router'
import { useEffect } from 'react'
import { AdminShell } from '#/components/admin/admin-shell'
import { parseAdminRedirect } from '#/lib/payment-link'
import { meQuery } from '#/lib/queries'
import { queryClient } from '#/lib/query-client'
import { isSignedIn } from '#/stores/session-store'
import { useUserStore } from '#/stores/user-store'

const AdminLayout = () => {
  const navigate = useNavigate()
  const profile = useUserStore((s) => s.profile)

  // Defense-in-depth: if the user's role is revoked mid-session, exit immediately.
  useEffect(() => {
    if (profile && profile.role !== 'admin') {
      void navigate({ to: '/app', replace: true })
    }
  }, [profile, navigate])

  if (profile && profile.role !== 'admin') return null

  return (
    <AdminShell>
      <Outlet />
    </AdminShell>
  )
}

/** Admin pages: only authenticated users with role === 'admin' may enter. */
export const Route = createFileRoute('/admin')({
  beforeLoad: async ({ location }) => {
    if (!isSignedIn()) {
      const target = parseAdminRedirect(location.pathname) ?? '/admin'
      throw redirect({
        to: '/login',
        search: { redirect: target },
        replace: true,
      })
    }

    let me
    try {
      me = await queryClient.fetchQuery({ ...meQuery, staleTime: 10_000 })
    } catch {
      throw redirect({ to: '/app', replace: true })
    }

    if (me.role !== 'admin') {
      throw redirect({ to: '/app', replace: true })
    }
  },
  component: AdminLayout,
})
