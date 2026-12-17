import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import {
  ASSET_BAR_COLORS,
  formatAdminFiat,
  formatAdminSecondaryFiat,
  formatShortDate,
} from '#/components/admin/admin-format'
import { KycBadge, RoleBadge } from '#/components/admin/kyc-badge'
import { UserPortfolioDrawer } from '#/components/admin/user-portfolio-drawer'
import { AssetIcon } from '#/components/assets/asset-icon'
import { Avatar } from '#/components/ui/avatar'
import { Button } from '#/components/ui/button'
import { Card, PANEL_CLASS } from '#/components/ui/card'
import { Icon } from '#/components/ui/icon'
import { LoadError } from '#/components/ui/load-error'
import { Pill } from '#/components/ui/pill'
import { Skeleton } from '#/components/ui/skeleton'
import { fromApiAsset, toNumber } from '#/lib/api-assets'
import { ASSETS, formatAsset } from '#/lib/assets'
import { userFromEmail } from '#/lib/auth'
import { cn } from '#/lib/cn'
import { formatNumber } from '#/lib/format'
import { adminOverviewQuery } from '#/lib/queries'
import { useWalletStore } from '#/stores/wallet-store'
import type {
  AdminOverview,
  AdminUserSummary,
  KycStatus,
} from '#/types/api'

const KYC_BUCKETS: readonly {
  readonly key: KycStatus
  readonly label: string
  readonly barClass: string
  readonly textClass: string
}[] = [
  {
    key: 'verified',
    label: 'Verified',
    barClass: 'bg-gn',
    textClass: 'text-gn',
  },
  {
    key: 'pending',
    label: 'Pending',
    barClass: 'bg-ac',
    textClass: 'text-ac',
  },
  {
    key: 'unverified',
    label: 'Unverified',
    barClass: 'bg-mu',
    textClass: 'text-mu',
  },
  {
    key: 'failed',
    label: 'Failed',
    barClass: 'bg-rd',
    textClass: 'text-rd',
  },
]

const DashboardSkeleton = () => (
  <div className="space-y-5" aria-busy="true" aria-label="Loading admin overview">
    <div className="grid grid-cols-4 gap-3.5 max-dt:grid-cols-2">
      {Array.from({ length: 4 }, (_, i) => (
        <Card key={i} className="p-5">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="mt-3 h-8 w-32" />
          <Skeleton className="mt-2.5 h-3 w-28" />
        </Card>
      ))}
    </div>
    <Card className="p-5">
      <Skeleton className="h-5 w-48" />
      <div className="mt-4 grid grid-cols-2 gap-3 max-dt:grid-cols-1">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-24 w-full rounded-2xl" />
        ))}
      </div>
    </Card>
    <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-4 max-dt:grid-cols-1">
      <Card className="p-5">
        <Skeleton className="h-5 w-36" />
        <Skeleton className="mt-4 h-2.5 w-full rounded-full" />
        <div className="mt-4 space-y-3">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-12 w-full rounded-xl" />
          ))}
        </div>
      </Card>
      <Card className="p-5">
        <Skeleton className="h-5 w-36" />
        <div className="mt-4 space-y-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-10 w-full rounded-xl" />
          ))}
        </div>
      </Card>
    </div>
  </div>
)

const KpiGrid = ({ data }: { readonly data: AdminOverview }) => {
  const currency = useWalletStore((s) => s.currency)
  const verifiedPct =
    data.users.total > 0
      ? Math.round((data.users.kyc.verified / data.users.total) * 100)
      : 0
  const holdingsSecondary = formatAdminSecondaryFiat(
    data.holdings.totalUsd,
    data.holdings.totalNgn,
    currency,
  )
  const todaySecondary = formatAdminSecondaryFiat(
    data.today.totalMovedUsd,
    data.today.totalMovedNgn,
    currency,
  )

  return (
    <section
      aria-label="Key platform metrics"
      className="grid grid-cols-4 gap-3.5 max-dt:grid-cols-2"
    >
      {/* Total Holdings */}
      <div className="rounded-card border border-[rgba(245,151,58,.32)] bg-[linear-gradient(155deg,rgba(245,151,58,.15),rgba(18,19,23,.98)_65%)] p-5">
        <div className="flex items-center justify-between gap-2 text-[13px] font-semibold text-ac">
          <span>Total holdings</span>
          <Icon name="wallet" className="size-4 opacity-85" />
        </div>
        <div className="mt-2.5 text-[28px] leading-[1.1] font-bold tracking-[-.03em] wrap-anywhere text-tx max-dt:text-[22px]">
          {formatAdminFiat(
            data.holdings.totalUsd,
            data.holdings.totalNgn,
            currency,
          )}
        </div>
        <div className="mt-1.5 text-[12px] text-mu">
          {holdingsSecondary ? `≈ ${holdingsSecondary}` : 'Across all user wallets'}
        </div>
      </div>

      {/* Moved Today */}
      <Card className="p-5">
        <div className="flex items-center justify-between gap-2 text-[13px] font-semibold text-mu">
          <span>Moved today</span>
          <span className="grid size-7 place-items-center rounded-lg bg-gns text-gn">
            <Icon name="activity" className="size-4" />
          </span>
        </div>
        <div className="mt-2 text-[28px] leading-[1.1] font-bold tracking-[-.03em] wrap-anywhere text-tx max-dt:text-[22px]">
          {formatAdminFiat(
            data.today.totalMovedUsd,
            data.today.totalMovedNgn,
            currency,
          )}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[12px] text-mu">
          <span className="font-semibold text-tx">
            {data.today.totalTxCount} tx
          </span>
          {todaySecondary ? <span>· ≈ {todaySecondary}</span> : <span>· UTC day</span>}
        </div>
      </Card>

      {/* Total Users */}
      <Card className="p-5">
        <div className="flex items-center justify-between gap-2 text-[13px] font-semibold text-mu">
          <span>Total users</span>
          <span className="grid size-7 place-items-center rounded-lg bg-bls text-bl">
            <Icon name="users" className="size-4" />
          </span>
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="text-[28px] leading-[1.1] font-bold tracking-[-.03em] text-tx max-dt:text-[22px]">
            {data.users.total.toLocaleString('en-US')}
          </span>
          {data.users.newLast7Days > 0 ? (
            <span className="rounded-full bg-gns px-2 py-px text-[11px] font-bold text-gn">
              +{data.users.newLast7Days} 7d
            </span>
          ) : null}
        </div>
        <div className="mt-1.5 text-[12px] text-mu">
          {data.users.active} active · {data.users.admins} admin
          {data.users.admins === 1 ? '' : 's'}
        </div>
      </Card>

      {/* KYC Verified */}
      <Card className="p-5">
        <div className="flex items-center justify-between gap-2 text-[13px] font-semibold text-mu">
          <span>KYC verified</span>
          <span className="grid size-7 place-items-center rounded-lg bg-gns text-gn">
            <Icon name="shield" className="size-4" />
          </span>
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="text-[28px] leading-[1.1] font-bold tracking-[-.03em] text-tx max-dt:text-[22px]">
            {data.users.kyc.verified.toLocaleString('en-US')}
          </span>
          <span className="text-[13px] font-semibold text-gn">
            {verifiedPct}%
          </span>
        </div>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-s3">
          <div
            className="h-full rounded-full bg-gn [transition:width_.3s]"
            style={{ width: `${verifiedPct}%` }}
          />
        </div>
      </Card>
    </section>
  )
}

const TodayVolumeSection = ({ data }: { readonly data: AdminOverview }) => {
  const currency = useWalletStore((s) => s.currency)
  const ordered = [...data.today.byAsset].sort((a, b) => {
    const valA = toNumber(a.valueUsd) ?? 0
    const valB = toNumber(b.valueUsd) ?? 0
    if (valA !== valB) return valB - valA
    return b.txCount - a.txCount
  })

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-bold text-tx">
            Transactions summary today
          </h2>
          <p className="mt-0.5 text-[13px] text-mu">
            Amount moved per token since 00:00 UTC across deposits, transfers and
            cash-outs.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <Pill tone="success">{data.today.depositCount} deposits</Pill>
          <Pill tone="info">{data.today.transferCount} transfers</Pill>
          <Pill tone="pending">{data.today.offrampCount} cash-outs</Pill>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 max-dt:grid-cols-1">
        {ordered.map((row) => {
          const sym = fromApiAsset(row.asset)
          const totalNum = toNumber(row.totalAmount) ?? 0
          const depNum = toNumber(row.depositAmount) ?? 0
          const trfNum = toNumber(row.transferAmount) ?? 0
          const offNum = toNumber(row.offrampAmount) ?? 0
          const hasVolume = totalNum > 0
          return (
            <div
              key={row.asset}
              className={cn(
                PANEL_CLASS,
                'p-4 [transition:border-color_.15s]',
                hasVolume ? 'hover:border-ln2' : 'opacity-70',
              )}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <AssetIcon asset={sym} className="size-9" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <b className="text-[15px] font-bold text-tx">{sym}</b>
                      <span className="rounded-full bg-s3 px-2 py-px text-[11px] font-semibold text-mu">
                        {row.txCount} tx
                      </span>
                    </div>
                    <small className="block truncate text-[12px] text-mu">
                      {ASSETS[sym].full}
                    </small>
                  </div>
                </div>
                <div className="text-right">
                  <b className="block text-[16px] font-bold text-tx">
                    {formatAdminFiat(row.valueUsd, row.valueNgn, currency)}
                  </b>
                  <small className="block font-mono text-[12px] text-mu">
                    {formatAsset(totalNum, sym)} {sym}
                  </small>
                </div>
              </div>

              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-s3">
                <div
                  className="h-full rounded-full [transition:width_.3s]"
                  style={{
                    width: `${hasVolume ? Math.max(row.sharePercent, 3) : 0}%`,
                    backgroundColor: ASSET_BAR_COLORS[sym],
                  }}
                />
              </div>

              <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-ln pt-2.5 text-[11px] text-mu">
                <div>
                  <span className="block text-mu2">Deposits</span>
                  <b className="font-mono font-semibold text-tx">
                    {formatAsset(depNum, sym)}
                  </b>
                </div>
                <div>
                  <span className="block text-mu2">Transfers</span>
                  <b className="font-mono font-semibold text-tx">
                    {formatAsset(trfNum, sym)}
                  </b>
                </div>
                <div className="text-right">
                  <span className="block text-mu2">Cash-outs</span>
                  <b className="font-mono font-semibold text-tx">
                    {formatAsset(offNum, sym)}
                  </b>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </Card>
  )
}

const HoldingsAndKycSection = ({ data }: { readonly data: AdminOverview }) => {
  const currency = useWalletStore((s) => s.currency)
  const navigate = useNavigate()
  const orderedHoldings = [...data.holdings.assets].sort((a, b) => {
    const valA = toNumber(a.valueUsd) ?? 0
    const valB = toNumber(b.valueUsd) ?? 0
    if (valA !== valB) return valB - valA
    return b.holdersCount - a.holdersCount
  })

  return (
    <div className="grid grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] gap-4 max-dt:grid-cols-1">
      {/* Holdings by Asset */}
      <Card className="p-5">
        <div className="flex items-baseline justify-between gap-2">
          <div>
            <h2 className="text-[17px] font-bold text-tx">Holdings by asset</h2>
            <p className="mt-0.5 text-[13px] text-mu">
              Total customer balances held on Pila.
            </p>
          </div>
          {data.holdings.usdNgnRate ? (
            <span className="font-mono text-[12px] text-mu">
              $1 = ₦{formatNumber(Number(data.holdings.usdNgnRate), 0)}
            </span>
          ) : null}
        </div>

        {/* Allocation bar */}
        <div
          className="mt-4 flex h-2.5 w-full overflow-hidden rounded-full bg-s3"
          aria-label="Platform holdings composition"
        >
          {orderedHoldings.map((assetRow) => {
            if (assetRow.sharePercent <= 0) return null
            const sym = fromApiAsset(assetRow.asset)
            return (
              <div
                key={assetRow.asset}
                style={{
                  width: `${Math.max(assetRow.sharePercent, 2)}%`,
                  backgroundColor: ASSET_BAR_COLORS[sym],
                }}
                title={`${sym}: ${assetRow.sharePercent.toFixed(1)}%`}
              />
            )
          })}
        </div>

        <div className="mt-3 divide-y divide-ln">
          {orderedHoldings.map((assetRow) => {
            const sym = fromApiAsset(assetRow.asset)
            const amountNum = toNumber(assetRow.amount) ?? 0
            return (
              <div
                key={assetRow.asset}
                className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3.5 py-3 first:pt-2 last:pb-0"
              >
                <AssetIcon asset={sym} className="size-10" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <b className="text-[15px] font-semibold text-tx">{sym}</b>
                    <span className="rounded-full bg-s2 px-2 py-px text-[11px] font-semibold text-mu">
                      {assetRow.sharePercent.toFixed(1)}%
                    </span>
                  </div>
                  <small className="block truncate text-[13px] text-mu">
                    {assetRow.holdersCount} holder
                    {assetRow.holdersCount === 1 ? '' : 's'} ·{' '}
                    {ASSETS[sym].full}
                  </small>
                </div>
                <div className="text-right">
                  <b className="block text-[15px] font-semibold text-tx">
                    {formatAdminFiat(
                      assetRow.valueUsd,
                      assetRow.valueNgn,
                      currency,
                    )}
                  </b>
                  <small className="block font-mono text-[12px] text-mu">
                    {formatAsset(amountNum, sym)} {sym}
                  </small>
                </div>
              </div>
            )
          })}
        </div>
      </Card>

      {/* KYC Breakdown + All-Time Activity */}
      <Card className="flex flex-col justify-between p-5">
        <div>
          <h2 className="text-[17px] font-bold text-tx">KYC verification</h2>
          <p className="mt-0.5 text-[13px] text-mu">
            Click a status to filter users.
          </p>

          <div className="mt-4 space-y-2">
            {KYC_BUCKETS.map(({ key, label, barClass, textClass }) => {
              const count = data.users.kyc[key]
              const pct =
                data.users.total > 0
                  ? Math.round((count / data.users.total) * 100)
                  : 0
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() =>
                    void navigate({
                      to: '/admin/users',
                      search: { kyc: key },
                    })
                  }
                  className="block w-full rounded-2xl border border-ln bg-s2 px-3.5 py-2.5 text-left [transition:border-color_.15s,background-color_.15s] hover:border-ln2 hover:bg-s3"
                >
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="font-semibold text-tx">{label}</span>
                    <span className="font-mono text-mu">
                      <b className={cn('font-bold', textClass)}>{count}</b> (
                      {pct}%)
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-s1">
                    <div
                      className={cn('h-full rounded-full', barClass)}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        <div className="mt-5 border-t border-ln pt-4">
          <div className="mb-2 text-[12px] font-semibold tracking-[.04em] text-mu uppercase">
            All-time platform transactions
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-ln bg-s2 px-3 py-2">
              <span className="block text-[11px] text-mu">Paid deposits</span>
              <b className="text-[16px] font-bold text-tx">
                {data.activity.deposits.paid.toLocaleString('en-US')}
              </b>
            </div>
            <div className="rounded-xl border border-ln bg-s2 px-3 py-2">
              <span className="block text-[11px] text-mu">Transfers</span>
              <b className="text-[16px] font-bold text-tx">
                {data.activity.transfers.succeeded.toLocaleString('en-US')}
              </b>
            </div>
            <div className="rounded-xl border border-ln bg-s2 px-3 py-2">
              <span className="block text-[11px] text-mu">Cash-outs</span>
              <b className="text-[16px] font-bold text-tx">
                {data.activity.offramps.completed.toLocaleString('en-US')}
              </b>
            </div>
          </div>
        </div>
      </Card>
    </div>
  )
}

const RecentUsersSection = ({
  users,
  onSelect,
}: {
  readonly users: readonly AdminUserSummary[]
  readonly onSelect: (user: AdminUserSummary) => void
}) => {
  const currency = useWalletStore((s) => s.currency)
  return (
    <Card className="p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-bold text-tx">Recent users</h2>
          <p className="mt-0.5 text-[13px] text-mu">
            Tap any user to inspect their portfolio, transactions, KYC and role.
          </p>
        </div>
        <Link
          to="/admin/users"
          className="inline-flex items-center gap-1.5 rounded-full border border-ln bg-s2 px-3.5 py-2 text-[13px] font-semibold text-ac no-underline hover:border-[rgba(245,151,58,.4)]"
        >
          All users
          <Icon name="chev" className="size-3.5" />
        </Link>
      </div>

      {users.length === 0 ? (
        <div className="py-8 text-center text-[14px] text-mu">
          No users have signed up yet.
        </div>
      ) : (
        <div className="-mx-2 divide-y divide-ln">
          {users.map((user) => {
            const identity = userFromEmail(user.email)
            return (
              <button
                key={user.id}
                type="button"
                onClick={() => onSelect(user)}
                className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-3.5 rounded-2xl px-3 py-3 text-left [transition:background-color_.15s] hover:bg-s2"
              >
                <Avatar name={identity.name} />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="truncate text-[14px] font-semibold text-tx">
                      {user.email}
                    </b>
                    {user.role === 'admin' ? <RoleBadge role="admin" /> : null}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[12px] text-mu">
                    <span>Joined {formatShortDate(user.createdAt)}</span>
                    <span className="dt:hidden">·</span>
                    <KycBadge
                      status={user.kycStatus}
                      className="px-2 py-px text-[11px] dt:hidden"
                    />
                  </div>
                </div>
                <div className="max-dt:hidden">
                  <KycBadge status={user.kycStatus} />
                </div>
                <div className="flex items-center gap-2.5 text-right">
                  <div>
                    <b className="block text-[14px] font-semibold text-tx">
                      {formatAdminFiat(user.totalUsd, user.totalNgn, currency)}
                    </b>
                    <small className="block text-[12px] text-mu">
                      {user.nonZeroAssetsCount} asset
                      {user.nonZeroAssetsCount === 1 ? '' : 's'}
                    </small>
                  </div>
                  <Icon name="chev" className="size-4 text-mu2" />
                </div>
              </button>
            )
          })}
        </div>
      )}
    </Card>
  )
}

export const AdminDashboardPage = () => {
  const overview = useQuery(adminOverviewQuery)
  const [selectedUser, setSelectedUser] = useState<AdminUserSummary | null>(
    null,
  )

  return (
    <>
      <title>Admin Dashboard · Pila</title>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1>Admin overview</h1>
          <p className="mt-1.5 text-mu">
            Total holdings, today&apos;s volume per token, and KYC readiness.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          {overview.data?.holdings.pricesStale ? (
            <Pill tone="pending">Prices stale</Pill>
          ) : null}
          <Button
            size="sm"
            variant="secondary"
            disabled={overview.isFetching}
            onClick={() => void overview.refetch()}
          >
            <Icon
              name="refresh"
              className={cn(
                'size-4',
                overview.isFetching && 'animate-rot',
              )}
            />
            Refresh
          </Button>
        </div>
      </header>

      {overview.isLoading ? (
        <DashboardSkeleton />
      ) : overview.isError || !overview.data ? (
        <Card className="p-4">
          <LoadError
            message="We couldn't load the admin overview."
            onRetry={() => void overview.refetch()}
          />
        </Card>
      ) : (
        <div className="space-y-5">
          <KpiGrid data={overview.data} />
          <TodayVolumeSection data={overview.data} />
          <HoldingsAndKycSection data={overview.data} />
          <RecentUsersSection
            users={overview.data.recentUsers}
            onSelect={setSelectedUser}
          />
        </div>
      )}

      <UserPortfolioDrawer
        user={selectedUser}
        onClose={() => setSelectedUser(null)}
      />
    </>
  )
}
