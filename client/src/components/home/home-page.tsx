import { DesktopOverview } from '#/components/home/desktop-overview'
import { MobileHomeHeader } from '#/components/home/mobile-home-header'
import { RecentActivity } from '#/components/home/recent-activity'

export const HomePage = () => (
  <>
    <MobileHomeHeader />
    <DesktopOverview />
    <RecentActivity />
  </>
)
