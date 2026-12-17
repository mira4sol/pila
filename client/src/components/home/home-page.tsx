import { DesktopOverview } from '#/components/home/desktop-overview'
import { MobileHomeHeader } from '#/components/home/mobile-home-header'
import { RecentActivity } from '#/components/home/recent-activity'
import { PullToRefresh } from '#/components/layout/pull-to-refresh'
import { refreshWalletData } from '#/lib/queries'

export const HomePage = () => (
  <PullToRefresh onRefresh={refreshWalletData}>
    <MobileHomeHeader />
    <DesktopOverview />
    <RecentActivity />
  </PullToRefresh>
)
