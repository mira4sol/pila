import { Link } from '@tanstack/react-router'
import { Icon } from '#/components/ui/icon'
import type { AppPath } from '#/lib/navigation'
import type { IconName } from '#/types/icon'

const ITEMS: readonly { to: AppPath; icon: IconName; label: string }[] = [
  { to: '/app', icon: 'home', label: 'Home' },
  { to: '/app/transactions', icon: 'tx', label: 'Transactions' },
  { to: '/app/faucet', icon: 'droplet', label: 'Faucet' },
]

/** Floating phone navigation (`.bnav`); the active item shows its label. */
export const BottomNav = () => (
  <nav
    aria-label="Main"
    className="safe-bottom-nav fixed left-1/2 z-30 flex -translate-x-1/2 gap-1.5 rounded-full border border-[#3b3024] bg-[rgba(21,22,26,.88)] p-[7px] shadow-[0_12px_32px_rgba(0,0,0,.5)] backdrop-blur-[14px] dt:hidden"
  >
    {ITEMS.map(({ to, icon, label }) => (
      <Link
        key={to}
        to={to}
        activeOptions={{ exact: true }}
        className="group flex h-[52px] items-center gap-2 rounded-full px-5 font-semibold no-underline"
        activeProps={{ className: 'bg-acs text-ac' }}
        inactiveProps={{ className: 'text-mu' }}
      >
        <Icon name={icon} />
        <span className="hidden group-data-[status=active]:inline">
          {label}
        </span>
      </Link>
    ))}
  </nav>
)
