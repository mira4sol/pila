import { createFileRoute } from '@tanstack/react-router'
import { AdminDashboardPage } from '#/components/admin/admin-dashboard-page'

export const Route = createFileRoute('/admin/')({
  component: AdminDashboardPage,
})
