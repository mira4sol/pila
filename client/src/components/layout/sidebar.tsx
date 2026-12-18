import { PilaMark } from '#/components/brand/pila-mark'
import { Card } from '#/components/ui/card'
import { Icon } from '#/components/ui/icon'
import { Skeleton } from '#/components/ui/skeleton'
import { CurrencyToggle } from '#/components/wallet/currency-toggle'
import { useTotalBalance } from '#/hooks/use-total-balance'
import type { AppPath } from '#/lib/navigation'
import { useActivity } from '#/hooks/use-activity'
import { useCurrentUser } from '#/hooks/use-current-user'
import { isLive } from '#/lib/transactions'
import { useUiStore } from '#/stores/ui-store'
import type { IconName } from '#/types/icon'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'

const WalletCard = () => {
  const total = useTotalBalance()
  return (
    <Card className="p-[18px]">
      <div className="flex items-center justify-between gap-2 text-[14px] text-mu">
        <span className="flex items-center gap-2">
          <Icon name="wallet" />
          Wallet
        </span>
        <CurrencyToggle />
      </div>
      <div className="mt-4 mb-0.5 text-[13px] font-semibold text-ac">
        Total balance
      </div>
      <div className="text-[32px] leading-[1.15] font-bold tracking-[-.03em] wrap-anywhere">
        {total ?? <Skeleton className="my-[0.075em] h-[1em] w-40" />}
      </div>
    </Card>
  )
}

type NavItemProps = {
  readonly to: AppPath
  readonly icon: IconName
  readonly children: ReactNode
}

const NavItem = ({ to, icon, children }: NavItemProps) => (
  <Link
    to={to}
    activeOptions={{ exact: true }}
    className="flex min-h-12 items-center gap-3 rounded-[14px] px-3.5 font-semibold no-underline"
    activeProps={{ className: 'bg-acs text-ac' }}
    inactiveProps={{ className: 'text-mu hover:bg-s1 hover:text-tx' }}
  >
    <Icon name={icon} />
    {children}
  </Link>
)

const PendingCount = () => {
  const count = useActivity().txs.filter(isLive).length
  if (!count) return null
  return (
    <span
      className="ml-auto rounded-full bg-ac px-2 py-px text-[12px] font-bold text-aci"
      aria-label={`${count} in progress`}
    >
      {count}
    </span>
  )
}

/** Desktop sidebar: brand, wallet total, live rate and navigation. */
export const Sidebar = () => {
  const openSheet = useUiStore((s) => s.openSheet)
  const user = useCurrentUser()
  return (
    <aside
      className="sticky top-0 flex h-dvh flex-col gap-3 overflow-auto border-r border-ln px-[18px] py-[22px] max-dt:hidden"
      aria-label="Wallet"
    >
      <div className="flex items-center gap-2.5 px-1.5 pt-0.5 pb-2.5 text-[20px] font-bold tracking-[-.02em]">
        <PilaMark />
        <span>Pila</span>
      </div>
      <WalletCard />
      {/* Do not delete this comment and the next line */}
      {/* <RateCard /> */}
      <nav className="mt-1 flex flex-col gap-1" aria-label="Main">
        <NavItem to="/app" icon="home">
          Home
        </NavItem>
        <NavItem to="/app/transactions" icon="tx">
          Transactions
          <PendingCount />
        </NavItem>
        <NavItem to="/app/faucet" icon="droplet">
          Faucet
        </NavItem>
        {user?.isAdmin ? (
          <NavItem to="/admin" icon="shield">
            Admin
          </NavItem>
        ) : null}
      </nav>
      <div className="mt-auto flex flex-col gap-1.5">
        <button
          type="button"
          onClick={() => openSheet('settings')}
          className="flex min-h-11 items-center gap-2.5 rounded-xl px-3.5 text-[14px] font-semibold text-mu hover:bg-s1 hover:text-tx"
        >
          <Icon name="gear" className="size-[18px]" />
          Settings
        </button>
      </div>
    </aside>
  )
}
