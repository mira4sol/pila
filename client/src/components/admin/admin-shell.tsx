import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { PilaMark } from '#/components/brand/pila-mark'
import { Modal } from '#/components/overlays/modal'
import { Avatar } from '#/components/ui/avatar'
import { Card } from '#/components/ui/card'
import { Icon } from '#/components/ui/icon'
import { CurrencyToggle } from '#/components/wallet/currency-toggle'
import { useCurrentUser } from '#/hooks/use-current-user'
import { useUiStore } from '#/stores/ui-store'
import type { IconName } from '#/types/icon'

type AdminNavTarget = '/admin' | '/admin/users'

const ADMIN_NAV: readonly {
  readonly to: AdminNavTarget
  readonly icon: IconName
  readonly label: string
}[] = [
  { to: '/admin', icon: 'grid', label: 'Dashboard' },
  { to: '/admin/users', icon: 'users', label: 'Users' },
]

const AdminBrand = () => (
  <div className="flex items-center gap-2.5">
    <PilaMark />
    <span className="text-[20px] font-bold tracking-[-.02em]">Pila</span>
    <span className="rounded-full border border-[rgba(245,151,58,.35)] bg-acs px-2 py-0.5 text-[11px] font-bold tracking-[.06em] text-ac uppercase">
      Admin
    </span>
  </div>
)

const AdminSidebar = () => {
  const user = useCurrentUser()
  const openModal = useUiStore((s) => s.openModal)

  return (
    <aside
      className="sticky top-0 flex h-dvh flex-col gap-3 overflow-auto border-r border-ln px-[18px] py-[22px] max-dt:hidden"
      aria-label="Admin navigation"
    >
      <div className="px-1.5 pt-0.5 pb-2">
        <AdminBrand />
      </div>

      <Card className="p-3.5">
        <div className="flex items-center justify-between gap-2 text-[13px] text-mu">
          <span className="font-semibold">Display currency</span>
          <CurrencyToggle />
        </div>
      </Card>

      <nav className="mt-1 flex flex-col gap-1" aria-label="Admin sections">
        {ADMIN_NAV.map(({ to, icon, label }) => (
          <Link
            key={to}
            to={to}
            activeOptions={{ exact: true }}
            className="flex min-h-12 items-center gap-3 rounded-[14px] px-3.5 font-semibold no-underline"
            activeProps={{ className: 'bg-acs text-ac' }}
            inactiveProps={{ className: 'text-mu hover:bg-s1 hover:text-tx' }}
          >
            <Icon name={icon} />
            {label}
          </Link>
        ))}
      </nav>

      <div className="mt-auto flex flex-col gap-2">
        <Link
          to="/app"
          className="flex min-h-11 items-center gap-2.5 rounded-xl border border-ln bg-s1 px-3.5 text-[14px] font-semibold text-mu no-underline hover:border-ln2 hover:text-tx"
        >
          <Icon name="wallet" className="size-[18px]" />
          Back to Wallet
        </Link>

        {user ? (
          <div className="flex items-center gap-2.5 rounded-2xl border border-ln bg-s1 px-3 py-2.5">
            <Avatar name={user.name} />
            <div className="min-w-0 flex-1">
              <b className="block truncate text-[13px] font-semibold text-tx">
                {user.name}
              </b>
              <small className="block truncate text-[12px] text-mu">
                {user.email}
              </small>
            </div>
            <button
              type="button"
              onClick={() => openModal({ kind: 'logout' })}
              aria-label="Log out"
              title="Log out"
              className="grid size-8 flex-none place-items-center rounded-lg text-mu hover:bg-s2 hover:text-rd"
            >
              <Icon name="out" className="size-[17px]" />
            </button>
          </div>
        ) : null}
      </div>
    </aside>
  )
}

const MobileAdminHeader = () => (
  <header className="mb-4 flex items-center justify-between gap-3 dt:hidden">
    <AdminBrand />
    <div className="flex items-center gap-2">
      <CurrencyToggle />
      <Link
        to="/app"
        aria-label="Back to Wallet"
        className="grid size-9 place-items-center rounded-full border border-ln bg-s1 text-mu no-underline hover:text-tx"
      >
        <Icon name="wallet" className="size-[18px]" />
      </Link>
    </div>
  </header>
)

const MobileAdminBottomNav = () => (
  <nav
    aria-label="Admin sections"
    className="safe-bottom-nav fixed left-1/2 z-30 flex -translate-x-1/2 gap-1.5 rounded-full border border-[#3b3024] bg-[rgba(21,22,26,.88)] p-[7px] shadow-[0_12px_32px_rgba(0,0,0,.5)] backdrop-blur-[14px] dt:hidden"
  >
    {ADMIN_NAV.map(({ to, icon, label }) => (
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

export const AdminShell = ({ children }: { readonly children: ReactNode }) => (
  <>
    <div className="grid min-h-full grid-cols-[280px_minmax(0,1fr)] max-dt:block">
      <AdminSidebar />
      <main className="w-full max-w-[1320px] px-[clamp(20px,3.5vw,48px)] pt-7 pb-[84px] max-dt:mx-auto max-dt:max-w-[680px] max-dt:px-4 max-dt:pt-[max(14px,env(safe-area-inset-top))] max-dt:pb-[130px]">
        <MobileAdminHeader />
        {children}
      </main>
    </div>
    <MobileAdminBottomNav />
    <Modal />
  </>
)
