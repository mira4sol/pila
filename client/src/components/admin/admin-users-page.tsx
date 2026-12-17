import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import {
  formatAdminFiat,
  formatAdminSecondaryFiat,
  formatShortDate,
} from '#/components/admin/admin-format'
import { KycBadge, RoleBadge } from '#/components/admin/kyc-badge'
import { UserPortfolioDrawer } from '#/components/admin/user-portfolio-drawer'
import { AssetIcon } from '#/components/assets/asset-icon'
import { Avatar } from '#/components/ui/avatar'
import { Button } from '#/components/ui/button'
import { Card } from '#/components/ui/card'
import { FilterChip } from '#/components/ui/choice-chip'
import { Icon } from '#/components/ui/icon'
import { LoadError } from '#/components/ui/load-error'
import { Pill } from '#/components/ui/pill'
import { SearchField } from '#/components/ui/search-field'
import { Skeleton } from '#/components/ui/skeleton'
import { useDebouncedValue } from '#/hooks/use-debounced-value'
import { fromApiAsset, toNumber } from '#/lib/api-assets'
import { userFromEmail } from '#/lib/auth'
import { cn } from '#/lib/cn'
import { adminUsersQuery } from '#/lib/queries'
import { useWalletStore } from '#/stores/wallet-store'
import type {
  AdminUserSummary,
  AdminUsersSort,
  KycStatus,
} from '#/types/api'

type KycFilter = 'all' | KycStatus

const KYC_FILTERS: readonly { readonly key: KycFilter; readonly label: string }[] =
  [
    { key: 'all', label: 'All' },
    { key: 'verified', label: 'Verified' },
    { key: 'pending', label: 'Pending' },
    { key: 'unverified', label: 'Unverified' },
    { key: 'failed', label: 'Failed' },
  ]

const SORT_OPTIONS: readonly {
  readonly value: AdminUsersSort
  readonly label: string
}[] = [
  { value: 'holdings_desc', label: 'Highest holdings' },
  { value: 'holdings_asc', label: 'Lowest holdings' },
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'email_asc', label: 'Email A–Z' },
]

const UsersSkeleton = () => (
  <Card className="divide-y divide-ln p-2" aria-busy="true" aria-label="Loading users">
    {Array.from({ length: 6 }, (_, i) => (
      <div key={i} className="flex items-center gap-3.5 px-3 py-3.5">
        <Skeleton className="size-10 rounded-full" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-3 w-28" />
        </div>
        <Skeleton className="h-6 w-20 rounded-full max-dt:hidden" />
        <Skeleton className="h-5 w-24" />
      </div>
    ))}
  </Card>
)

export const AdminUsersPage = ({
  initialKycFilter = 'all',
}: {
  readonly initialKycFilter?: KycFilter
}) => {
  const currency = useWalletStore((s) => s.currency)
  const [kycFilter, setKycFilter] = useState<KycFilter>(initialKycFilter)
  const [searchInput, setSearchInput] = useState('')
  const [sort, setSort] = useState<AdminUsersSort>('holdings_desc')
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)
  const [selectedFallback, setSelectedFallback] =
    useState<AdminUserSummary | null>(null)

  useEffect(() => {
    setKycFilter(initialKycFilter)
  }, [initialKycFilter])

  const debouncedSearch = useDebouncedValue(searchInput.trim(), 250)

  const usersQuery = useQuery(
    adminUsersQuery({
      q: debouncedSearch || undefined,
      kyc: kycFilter,
      sort,
      limit: 200,
    }),
  )

  const summary = usersQuery.data?.summary
  const users = usersQuery.data?.users ?? []

  // Keep the drawer user object fresh whenever the list refreshes after KYC/role updates.
  const activeDrawerUser =
    selectedUserId === null
      ? null
      : (users.find((u) => u.id === selectedUserId) ?? selectedFallback)

  const kycCountFor = (key: KycFilter): number | null => {
    if (!summary) return null
    if (key === 'all') return summary.totalUsers
    return summary.kycCounts[key]
  }

  return (
    <>
      <title>Users · Admin · Pila</title>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1>Users</h1>
          <p className="mt-1.5 text-mu">
            All Pila accounts, total holdings and KYC status. Tap any user for
            their full asset portfolio and transactions.
          </p>
        </div>
        <Button
          size="sm"
          variant="secondary"
          disabled={usersQuery.isFetching}
          onClick={() => void usersQuery.refetch()}
        >
          <Icon
            name="refresh"
            className={cn(
              'size-4',
              usersQuery.isFetching && 'animate-rot',
            )}
          />
          Refresh
        </Button>
      </header>

      {/* Summary Strip */}
      {summary ? (
        <div className="mb-4 grid grid-cols-3 gap-3 max-dt:grid-cols-1">
          <Card className="flex items-center justify-between px-4 py-3.5">
            <span className="text-[13px] font-medium text-mu">Showing users</span>
            <b className="text-[18px] font-bold text-tx">
              {summary.filteredUsers.toLocaleString('en-US')}
              {summary.filteredUsers !== summary.totalUsers ? (
                <span className="ml-1 text-[13px] font-normal text-mu">
                  / {summary.totalUsers.toLocaleString('en-US')}
                </span>
              ) : null}
            </b>
          </Card>
          <Card className="flex items-center justify-between px-4 py-3.5">
            <span className="text-[13px] font-medium text-mu">KYC verified</span>
            <b className="text-[18px] font-bold text-gn">
              {summary.verifiedCount.toLocaleString('en-US')}
              <span className="ml-1.5 text-[13px] font-semibold text-mu">
                (
                {summary.totalUsers > 0
                  ? Math.round((summary.verifiedCount / summary.totalUsers) * 100)
                  : 0}
                %)
              </span>
            </b>
          </Card>
          <Card className="flex items-center justify-between px-4 py-3.5">
            <span className="text-[13px] font-medium text-mu">
              Filtered holdings
            </span>
            <b className="text-[18px] font-bold text-ac">
              {formatAdminFiat(
                summary.totalHoldingsUsd,
                summary.totalHoldingsNgn,
                currency,
              )}
            </b>
          </Card>
        </div>
      ) : null}

      {/* Filters, Search & Sort */}
      <div className="mb-4 flex flex-wrap items-center gap-2.5">
        <div className="flex flex-wrap gap-2">
          {KYC_FILTERS.map(({ key, label }) => {
            const count = kycCountFor(key)
            return (
              <FilterChip
                key={key}
                selected={kycFilter === key}
                onClick={() => setKycFilter(key)}
              >
                {label}
                <span className="font-medium opacity-70">
                  {count === null ? '–' : count}
                </span>
              </FilterChip>
            )
          })}
        </div>

        <SearchField
          id="admin-user-search"
          placeholder="Search user email"
          aria-label="Search users by email"
          value={searchInput}
          onChange={(e) => setSearchInput(e.currentTarget.value)}
        />

        <label className="relative flex items-center">
          <span className="sr-only">Sort users</span>
          <select
            aria-label="Sort users"
            value={sort}
            onChange={(e) => setSort(e.currentTarget.value as AdminUsersSort)}
            className="select-chevron min-h-11 rounded-full border border-ln bg-s1 pr-9 pl-4 text-[14px] font-semibold text-tx outline-none focus:border-ac"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value} className="bg-s1 text-tx">
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Users Directory */}
      {usersQuery.isLoading ? (
        <UsersSkeleton />
      ) : usersQuery.isError ? (
        <Card className="p-4">
          <LoadError
            message="We couldn't load users right now."
            onRetry={() => void usersQuery.refetch()}
          />
        </Card>
      ) : users.length === 0 ? (
        <Card className="px-4 py-14 text-center text-mu">
          <div className="mx-auto mb-3.5 grid size-[52px] place-items-center rounded-full bg-s2">
            <Icon name="users" />
          </div>
          <b className="mb-1 block text-tx">No matching users</b>
          Try clearing your search or switching KYC filter.
        </Card>
      ) : (
        <Card className="overflow-hidden p-1.5">
          {/* Desktop table column header */}
          <div className="grid grid-cols-[minmax(0,1.7fr)_140px_140px_minmax(130px,0.75fr)_24px] items-center gap-3 border-b border-ln px-3.5 py-2.5 text-[12px] font-semibold tracking-[.03em] text-mu uppercase max-dt:hidden">
            <span>User</span>
            <span>KYC</span>
            <span>Assets held</span>
            <span className="text-right">Total holdings</span>
            <span aria-hidden="true" />
          </div>

          <div className="divide-y divide-ln">
            {users.map((user) => {
              const identity = userFromEmail(user.email)
              const heldAssets = user.assets.filter(
                (a) => (toNumber(a.amount) ?? 0) > 0,
              )
              const secondary = formatAdminSecondaryFiat(
                user.totalUsd,
                user.totalNgn,
                currency,
              )

              return (
                <button
                  key={user.id}
                  type="button"
                  onClick={() => {
                    setSelectedUserId(user.id)
                    setSelectedFallback(user)
                  }}
                  className="grid w-full grid-cols-[minmax(0,1.7fr)_140px_140px_minmax(130px,0.75fr)_24px] items-center gap-3 rounded-2xl px-3.5 py-3 text-left [transition:background-color_.15s] hover:bg-s2 max-dt:grid-cols-[auto_minmax(0,1fr)_auto]"
                >
                  {/* Desktop: avatar + user info; Mobile: avatar in col 1 */}
                  <div className="flex min-w-0 items-center gap-3 max-dt:contents">
                    <Avatar name={identity.name} />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <b className="truncate text-[14px] font-semibold text-tx">
                          {user.email}
                        </b>
                        {user.role === 'admin' ? (
                          <RoleBadge
                            role="admin"
                            className="px-2 py-px text-[11px]"
                          />
                        ) : null}
                        {user.status === 'suspended' ? (
                          <Pill tone="danger" className="px-2 py-px text-[11px]">
                            Suspended
                          </Pill>
                        ) : null}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[12px] text-mu">
                        <span>Joined {formatShortDate(user.createdAt)}</span>
                        {user.country ? <span>· {user.country}</span> : null}
                      </div>
                      <div className="mt-1.5 flex items-center gap-2 dt:hidden">
                        <KycBadge
                          status={user.kycStatus}
                          className="px-2 py-px text-[11px]"
                        />
                        {heldAssets.length > 0 ? (
                          <span className="text-[11px] text-mu">
                            {heldAssets.length} asset
                            {heldAssets.length === 1 ? '' : 's'}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {/* Desktop KYC column */}
                  <div className="max-dt:hidden">
                    <KycBadge status={user.kycStatus} />
                  </div>

                  {/* Desktop Held Assets icons */}
                  <div className="flex items-center gap-1.5 max-dt:hidden">
                    {heldAssets.length === 0 ? (
                      <span className="text-[12px] text-mu2">Empty</span>
                    ) : (
                      <>
                        <div className="flex -space-x-1.5">
                          {heldAssets.map((a) => (
                            <span
                              key={a.asset}
                              className="rounded-full ring-2 ring-s1"
                            >
                              <AssetIcon
                                asset={fromApiAsset(a.asset)}
                                className="size-6"
                              />
                            </span>
                          ))}
                        </div>
                        <span className="ml-1 text-[12px] text-mu">
                          {heldAssets.length}
                        </span>
                      </>
                    )}
                  </div>

                  {/* Total holdings */}
                  <div className="text-right max-dt:flex max-dt:items-center max-dt:gap-2">
                    <div>
                      <b className="block text-[15px] font-bold text-tx">
                        {formatAdminFiat(user.totalUsd, user.totalNgn, currency)}
                      </b>
                      {secondary ? (
                        <small className="block text-[12px] text-mu">
                          {secondary}
                        </small>
                      ) : null}
                    </div>
                    <Icon
                      name="chev"
                      className="size-4 text-mu2 dt:hidden"
                    />
                  </div>

                  {/* Desktop chevron */}
                  <Icon
                    name="chev"
                    className="ml-auto size-4 text-mu2 max-dt:hidden"
                  />
                </button>
              )
            })}
          </div>
        </Card>
      )}

      <UserPortfolioDrawer
        user={activeDrawerUser}
        onClose={() => {
          setSelectedUserId(null)
          setSelectedFallback(null)
        }}
      />
    </>
  )
}
