import { createFileRoute, redirect } from '@tanstack/react-router'
import { LandingPage } from '#/components/landing/landing-page'
import { isNativePlatform } from '#/lib/nearby/native-bridge'

export const Route = createFileRoute('/')({
  // The mobile app has no landing page: it opens straight into the wallet.
  beforeLoad: () => {
    if (isNativePlatform()) throw redirect({ to: '/app', replace: true })
  },
  component: LandingPage,
})
