import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import {
  ASSET_BAR_COLORS,
  formatAdminFiat,
  formatAdminSecondaryFiat,
  formatCompactDateTime,
  formatShortDate,
} from '#/components/admin/admin-format'
import { KycBadge, RoleBadge } from '#/components/admin/kyc-badge'
import { AssetIcon } from '#/components/assets/asset-icon'
import { Avatar } from '#/components/ui/avatar'
import { Button } from '#/components/ui/button'
import { PANEL_CLASS } from '#/components/ui/card'
import { CopyIconButton } from '#/components/ui/copy-button'
import { Icon } from '#/components/ui/icon'
import { IconButton } from '#/components/ui/icon-button'
import { LoadError } from '#/components/ui/load-error'
import { Pill } from '#/components/ui/pill'
import type { PillTone } from '#/components/ui/pill'
import { Skeleton } from '#/components/ui/skeleton'
import { Spinner } from '#/components/ui/spinner'
import { useCurrentUser } from '#/hooks/use-current-user'
import { fromApiAsset, toNumber } from '#/lib/api-assets'
import { ASSETS, formatAsset } from '#/lib/assets'
import { userFromEmail } from '#/lib/auth'
import { cn } from '#/lib/cn'
import { shorten } from '#/lib/format'
import { errorMessage } from '#/lib/http-client'
import {
  updateAdminUserKyc,
  updateAdminUserRole,
} from '#/lib/http_requests/admin.request'
import {
  adminUserDetailQuery,
  invalidateAdminQueries,
} from '#/lib/queries'
import { notify } from '#/stores/actions'
import { useWalletStore } from '#/stores/wallet-store'
import type {
  AdminUpdatableKycStatus,
  AdminUserAsset,
  AdminUserSummary,
  AdminUserTransaction,
  UserRole,
} from '#/types/api'
import type { IconName } from '#/types/icon'

const KYC_OPTIONS: readonly {
  readonly value: AdminUpdatableKycStatus
  readonly label: string
}[] = [
  { value: 'unverified', label: 'Unverified' },
  { value: 'pending', label: 'Pending' },
  { value: 'verified', label: 'Verified' },
]

const ROLE_OPTIONS: readonly {
  readonly value: UserRole
  readonly label: string
}[] = [
  { value: 'user', label: 'User' },
  { value: 'admin', label: 'Admin' },
]

const txKindMeta = (
  tx: AdminUserTransaction,
): { readonly label: string; readonly icon: IconName; readonly tint: string } => {
  switch (tx.kind) {
    case 'deposit':
      return {
        label: 'Deposit',
        icon: 'down',
        tint: 'bg-gns text-gn',
      }
    case 'internal_transfer':
      return tx.direction === 'in'
        ? {
            label: 'Received from Pila user',
            icon: 'down',
            tint: 'bg-gns text-gn',
          }
        : {
            label: 'Sent to Pila user',
            icon: 'up',
            tint: 'bg-acs text-ac',
          }
    case 'external_transfer':
      return {
        label: 'External Fiber transfer',
        icon: 'bolt',
        tint: 'bg-bls text-bl',
      }
    case 'offramp':
      return {
        label: 'Bank cash-out',
        icon: 'bank',
        tint: 'bg-acs text-ac',
      }
  }
}

const txStatusMeta = (
  status: string,
): { readonly tone: PillTone; readonly label: string } => {
  switch (status) {
    case 'paid':
    case 'succeeded':
    case 'completed':
      return { tone: 'success', label: status }
    case 'open':
    case 'pending':
    case 'processing':
      return { tone: 'pending', label: status }
    case 'failed':
    case 'expired':
    case 'cancelled':
    case 'reversed':
      return { tone: 'danger', label: status }
    default:
      return { tone: 'muted', label: status }
  }
}

const sortPortfolioAssets = (
  assets: readonly AdminUserAsset[],
): readonly AdminUserAsset[] =>
  [...assets].sort((a, b) => {
    const valA = toNumber(a.valueUsd) ?? 0
    const valB = toNumber(b.valueUsd) ?? 0
    if (valA !== valB) return valB - valA
    const amtA = toNumber(a.amount) ?? 0
    const amtB = toNumber(b.amount) ?? 0
    return amtB - amtA
  })

type PendingChange =
  | {
      readonly kind: 'kyc'
      readonly from: AdminUserSummary['kycStatus']
      readonly to: AdminUpdatableKycStatus
    }
  | {
      readonly kind: 'role'
      readonly from: UserRole
      readonly to: UserRole
    }

type UserPortfolioDrawerProps = {
  readonly user: AdminUserSummary | null
  readonly onClose: () => void
}

export const UserPortfolioDrawer = ({
  user,
  onClose,
}: UserPortfolioDrawerProps) => {
  const open = user !== null
  const currency = useWalletStore((s) => s.currency)
  const currentUser = useCurrentUser()
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const [controlsUnlocked, setControlsUnlocked] = useState(false)
  const [pendingChange, setPendingChange] = useState<PendingChange | null>(null)

  const detailQuery = useQuery({
    ...adminUserDetailQuery(user?.id ?? ''),
    enabled: Boolean(user?.id),
  })

  useEffect(() => {
    setControlsUnlocked(false)
    setPendingChange(null)
  }, [user?.id, open])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (pendingChange) {
        setPendingChange(null)
        return
      }
      onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    const id = setTimeout(
      () => closeButtonRef.current?.focus({ preventScroll: true }),
      120,
    )
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      clearTimeout(id)
    }
  }, [open, onClose, pendingChange])

  const kycMutation = useMutation({
    mutationFn: (kycStatus: AdminUpdatableKycStatus) => {
      if (!user) throw new Error('No user selected')
      return updateAdminUserKyc(user.id, kycStatus)
    },
    onSuccess: async (updated) => {
      setPendingChange(null)
      setControlsUnlocked(false)
      await invalidateAdminQueries(updated.id)
      notify(`KYC status set to ${updated.kycStatus} for ${updated.email}`)
    },
    onError: (error) => {
      setPendingChange(null)
      notify(errorMessage(error, 'Could not update KYC status.'))
    },
  })

  const roleMutation = useMutation({
    mutationFn: (role: UserRole) => {
      if (!user) throw new Error('No user selected')
      return updateAdminUserRole(user.id, role)
    },
    onSuccess: async (updated) => {
      setPendingChange(null)
      setControlsUnlocked(false)
      await invalidateAdminQueries(updated.id)
      notify(
        `${updated.email} is now ${updated.role === 'admin' ? 'an Admin' : 'a regular User'}`,
      )
    },
    onError: (error) => {
      setPendingChange(null)
      notify(errorMessage(error, 'Could not update user role.'))
    },
  })

  const isMutating = kycMutation.isPending || roleMutation.isPending

  const confirmPendingChange = () => {
    if (!pendingChange || isMutating) return
    if (pendingChange.kind === 'kyc') {
      kycMutation.mutate(pendingChange.to)
    } else {
      roleMutation.mutate(pendingChange.to)
    }
  }

  const detail = detailQuery.data
  const displayUser = detail?.user ?? user
  const portfolioAssets = sortPortfolioAssets(
    detail?.portfolio.assets ?? user?.assets ?? [],
  )
  const totalUsd = detail?.portfolio.totalUsd ?? user?.totalUsd ?? '0.00'
  const totalNgn = detail?.portfolio.totalNgn ?? user?.totalNgn ?? null
  const isSelf = Boolean(displayUser && currentUser?.id === displayUser.id)
  const identity = displayUser ? userFromEmail(displayUser.email) : null

  return (
    <>
      <div
        onClick={onClose}
        className={cn(
          'fixed inset-0 z-40 bg-[rgba(0,0,0,.62)] backdrop-blur-[2px] [transition:opacity_.25s]',
          open
            ? 'pointer-events-auto opacity-100'
            : 'pointer-events-none opacity-0',
        )}
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-user-drawer-title"
        aria-hidden={!open}
        className={cn(
          'fixed right-0 bottom-0 left-0 z-50 flex max-h-[92dvh] flex-col rounded-t-[26px] border border-ln bg-s1 shadow-[0_-20px_50px_rgba(0,0,0,.5)] [transition:transform_.32s_cubic-bezier(.2,.8,.2,1)]',
          'dt:top-3 dt:right-3 dt:bottom-3 dt:left-auto dt:max-h-none dt:w-[min(540px,calc(100vw-24px))] dt:rounded-[26px] dt:shadow-[-20px_0_60px_rgba(0,0,0,.55)]',
          open
            ? '[transform:none]'
            : '[transform:translateY(105%)] dt:[transform:translateX(110%)]',
        )}
      >
        <div className="mx-auto mt-2.5 h-[5px] w-10 flex-none rounded-[5px] bg-ln2 dt:hidden" />

        <header className="flex flex-none items-center justify-between gap-3 border-b border-ln px-5 py-3.5">
          <div className="min-w-0">
            <h2
              id="admin-user-drawer-title"
              className="truncate text-[17px] font-bold text-tx"
            >
              User Portfolio &amp; Controls
            </h2>
            {displayUser ? (
              <p className="truncate text-[13px] text-mu">{displayUser.email}</p>
            ) : null}
          </div>
          <IconButton
            ref={closeButtonRef}
            icon="x"
            label="Close user details"
            onClick={onClose}
          />
        </header>

        {displayUser && identity ? (
          <div className="flex-1 overflow-auto overscroll-contain px-5 pt-4 pb-[calc(28px+env(safe-area-inset-bottom))]">
            {/* User Identity Summary */}
            <div className={cn(PANEL_CLASS, 'flex items-center gap-3.5 p-4')}>
              <Avatar name={identity.name} size="lg" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <b className="truncate text-[16px] font-bold text-tx">
                    {identity.name}
                  </b>
                  <RoleBadge role={displayUser.role} />
                  {displayUser.status === 'suspended' ? (
                    <Pill tone="danger">Suspended</Pill>
                  ) : null}
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-[13px] text-mu">
                  <span className="truncate font-mono">{displayUser.email}</span>
                  <CopyIconButton
                    value={displayUser.email}
                    label="Copy email"
                  />
                </div>
                <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-mu2">
                  <span>Joined {formatShortDate(displayUser.createdAt)}</span>
                  {displayUser.country ? (
                    <span>
                      Region: {displayUser.country}
                      {displayUser.defaultCurrency
                        ? ` (${displayUser.defaultCurrency})`
                        : ''}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            {/* Admin Controls: KYC Status & Role (locked by default to prevent accidental edits) */}
            <div className={cn(PANEL_CLASS, 'mt-4 p-4')}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Icon
                    name="lock"
                    className={cn(
                      'size-4',
                      controlsUnlocked ? 'text-ac' : 'text-mu',
                    )}
                  />
                  <h3 className="m-0 text-[14px] font-bold text-tx">
                    KYC &amp; Access Controls
                  </h3>
                </div>
                <Button
                  size="sm"
                  variant={controlsUnlocked ? 'ghost' : 'secondary'}
                  disabled={isMutating}
                  onClick={() => {
                    setControlsUnlocked((v) => !v)
                    setPendingChange(null)
                  }}
                >
                  {controlsUnlocked ? 'Done' : 'Edit'}
                </Button>
              </div>

              {!controlsUnlocked ? (
                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl border border-ln bg-s1 px-3 py-2.5">
                    <span className="block text-[11px] font-medium text-mu">
                      KYC status
                    </span>
                    <div className="mt-1.5">
                      <KycBadge status={displayUser.kycStatus} />
                    </div>
                  </div>
                  <div className="rounded-xl border border-ln bg-s1 px-3 py-2.5">
                    <span className="block text-[11px] font-medium text-mu">
                      Account role
                    </span>
                    <div className="mt-1.5">
                      <RoleBadge role={displayUser.role} />
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <div className="mt-3">
                    <div className="mb-1.5 flex items-center justify-between text-[12px] text-mu">
                      <span>Set KYC verification status</span>
                      <KycBadge
                        status={displayUser.kycStatus}
                        className="px-2 py-px text-[11px]"
                      />
                    </div>
                    <div
                      role="group"
                      aria-label="Set KYC status"
                      className="grid grid-cols-3 gap-1 rounded-2xl border border-ln bg-s1 p-1"
                    >
                      {KYC_OPTIONS.map(({ value, label }) => {
                        const active = displayUser.kycStatus === value
                        return (
                          <button
                            key={value}
                            type="button"
                            disabled={isMutating || active}
                            aria-pressed={active}
                            onClick={() =>
                              setPendingChange({
                                kind: 'kyc',
                                from: displayUser.kycStatus,
                                to: value,
                              })
                            }
                            className={cn(
                              'min-h-10 rounded-xl px-2 text-[13px] font-semibold [transition:background-color_.15s,color_.15s] disabled:cursor-default',
                              active
                                ? value === 'verified'
                                  ? 'bg-gns text-gn shadow-[inset_0_0_0_1px_rgba(61,214,140,.35)]'
                                  : value === 'pending'
                                    ? 'bg-acs text-ac shadow-[inset_0_0_0_1px_rgba(245,151,58,.35)]'
                                    : 'bg-s3 text-tx shadow-[inset_0_0_0_1px_var(--color-ln2)]'
                                : 'text-mu hover:bg-s2 hover:text-tx disabled:opacity-50',
                            )}
                          >
                            {label}
                          </button>
                        )
                      })}
                    </div>
                    {displayUser.kycStatus === 'failed' ? (
                      <p className="mt-1.5 text-[12px] text-rd">
                        Current status is Failed. Select Verified, Pending, or
                        Unverified above to override.
                      </p>
                    ) : null}
                  </div>

                  <div className="mt-4 border-t border-ln pt-3.5">
                    <div className="mb-1.5 flex items-center justify-between text-[12px] text-mu">
                      <span>Account role</span>
                      {isSelf ? (
                        <span className="text-mu2">Your account (locked)</span>
                      ) : null}
                    </div>
                    <div
                      role="group"
                      aria-label="Set user role"
                      className="grid grid-cols-2 gap-1 rounded-2xl border border-ln bg-s1 p-1"
                    >
                      {ROLE_OPTIONS.map(({ value, label }) => {
                        const active = displayUser.role === value
                        return (
                          <button
                            key={value}
                            type="button"
                            disabled={isSelf || isMutating || active}
                            aria-pressed={active}
                            onClick={() =>
                              setPendingChange({
                                kind: 'role',
                                from: displayUser.role,
                                to: value,
                              })
                            }
                            className={cn(
                              'min-h-10 rounded-xl px-3 text-[13px] font-semibold [transition:background-color_.15s,color_.15s] disabled:cursor-default',
                              active
                                ? value === 'admin'
                                  ? 'bg-bls text-bl shadow-[inset_0_0_0_1px_rgba(122,176,255,.35)]'
                                  : 'bg-s3 text-tx shadow-[inset_0_0_0_1px_var(--color-ln2)]'
                                : 'text-mu hover:bg-s2 hover:text-tx disabled:opacity-45',
                            )}
                          >
                            {label}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </>
              )}

              {detail?.kyc.latestVerification ? (
                <div className="mt-3 rounded-xl border border-ln bg-s1 px-3 py-2 text-[12px] text-mu">
                  <div className="flex items-center justify-between gap-2">
                    <span>Latest Dojah check</span>
                    <span className="font-mono text-tx">
                      {detail.kyc.latestVerification.referenceId}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-2 text-mu2">
                    <span>Status: {detail.kyc.latestVerification.status}</span>
                    <span>
                      Updated{' '}
                      {formatCompactDateTime(
                        detail.kyc.latestVerification.updatedAt,
                      )}
                    </span>
                  </div>
                </div>
              ) : null}
            </div>

            {/* Total Holdings Hero */}
            <div className="mt-4 rounded-2xl border border-[rgba(245,151,58,.28)] bg-[linear-gradient(145deg,rgba(245,151,58,.14),rgba(23,24,29,.95)_62%)] p-4">
              <div className="flex items-center justify-between gap-2 text-[13px] font-semibold text-ac">
                <span>Total holdings</span>
                <span className="text-[12px] font-medium text-mu">
                  {
                    portfolioAssets.filter((a) => (toNumber(a.amount) ?? 0) > 0)
                      .length
                  }{' '}
                  of {portfolioAssets.length} assets held
                </span>
              </div>
              <div className="mt-1 text-[30px] leading-[1.1] font-bold tracking-[-.03em] text-tx">
                {formatAdminFiat(totalUsd, totalNgn, currency)}
              </div>
              {formatAdminSecondaryFiat(totalUsd, totalNgn, currency) ? (
                <div className="mt-0.5 text-[13px] text-mu">
                  ≈ {formatAdminSecondaryFiat(totalUsd, totalNgn, currency)}
                </div>
              ) : null}

              {/* Portfolio allocation bar */}
              <div
                className="mt-3.5 flex h-2 w-full overflow-hidden rounded-full bg-s3"
                aria-label="Asset allocation"
              >
                {portfolioAssets.map((a) => {
                  if (a.sharePercent <= 0) return null
                  const sym = fromApiAsset(a.asset)
                  return (
                    <div
                      key={a.asset}
                      style={{
                        width: `${Math.max(a.sharePercent, 2)}%`,
                        backgroundColor: ASSET_BAR_COLORS[sym],
                      }}
                      title={`${sym}: ${a.sharePercent.toFixed(1)}%`}
                    />
                  )
                })}
              </div>
            </div>

            {/* Portfolio Summary by Asset */}
            <div className="mt-5">
              <div className="mb-2 flex items-baseline justify-between">
                <h3 className="m-0 text-[15px] font-bold text-tx">
                  Portfolio by asset
                </h3>
                <span className="text-[12px] text-mu">Balance &amp; value</span>
              </div>
              <div className={cn(PANEL_CLASS, 'divide-y divide-ln p-1.5')}>
                {portfolioAssets.map((assetRow) => {
                  const sym = fromApiAsset(assetRow.asset)
                  const info = ASSETS[sym]
                  const amountNum = toNumber(assetRow.amount) ?? 0
                  const hasBalance = amountNum > 0
                  return (
                    <div
                      key={assetRow.asset}
                      className={cn(
                        'grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-3 py-2.5',
                        !hasBalance && 'opacity-55',
                      )}
                    >
                      <AssetIcon asset={sym} className="size-9" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <b className="text-[14px] font-semibold text-tx">
                            {sym}
                          </b>
                          {hasBalance && assetRow.sharePercent > 0 ? (
                            <span className="rounded-full bg-s3 px-1.5 py-px text-[11px] font-semibold text-mu">
                              {assetRow.sharePercent.toFixed(1)}%
                            </span>
                          ) : null}
                        </div>
                        <small className="block truncate text-[12px] text-mu">
                          {info.full}
                          {assetRow.priceUsd
                            ? ` · $${Number(assetRow.priceUsd).toLocaleString('en-US', { maximumFractionDigits: 6 })}`
                            : ''}
                        </small>
                      </div>
                      <div className="text-right">
                        <b className="block text-[14px] font-semibold text-tx">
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
            </div>

            {/* Recent Transactions */}
            <div className="mt-5">
              <div className="mb-2 flex items-baseline justify-between gap-2">
                <h3 className="m-0 text-[15px] font-bold text-tx">
                  Recent transactions
                </h3>
                {detail ? (
                  <span className="text-[12px] text-mu">
                    {detail.activity.paidDepositsCount} deposits ·{' '}
                    {detail.activity.transfersCount} transfers ·{' '}
                    {detail.activity.completedOfframpsCount} cash-outs
                  </span>
                ) : null}
              </div>

              {detailQuery.isLoading ? (
                <div className={cn(PANEL_CLASS, 'space-y-3 p-3.5')}>
                  {Array.from({ length: 4 }, (_, i) => (
                    <div key={i} className="flex items-center gap-3">
                      <Skeleton className="size-9 rounded-full" />
                      <div className="flex-1 space-y-1.5">
                        <Skeleton className="h-3.5 w-36" />
                        <Skeleton className="h-3 w-24" />
                      </div>
                      <Skeleton className="h-4 w-20" />
                    </div>
                  ))}
                </div>
              ) : detailQuery.isError ? (
                <div className={cn(PANEL_CLASS, 'p-2')}>
                  <LoadError
                    message="Could not load user transactions."
                    onRetry={() => void detailQuery.refetch()}
                  />
                </div>
              ) : detail && detail.recentTransactions.length > 0 ? (
                <div className={cn(PANEL_CLASS, 'divide-y divide-ln p-1.5')}>
                  {detail.recentTransactions.map((tx) => {
                    const sym = fromApiAsset(tx.asset)
                    const amountNum = toNumber(tx.amount) ?? 0
                    const kindMeta = txKindMeta(tx)
                    const statusMeta = txStatusMeta(tx.status)
                    const isCredit = tx.direction === 'in'
                    return (
                      <div
                        key={tx.id}
                        className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-3 py-2.5"
                      >
                        <span
                          className={cn(
                            'grid size-9 flex-none place-items-center rounded-full',
                            kindMeta.tint,
                          )}
                        >
                          <Icon name={kindMeta.icon} className="size-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <b className="truncate text-[13px] font-semibold text-tx">
                              {kindMeta.label}
                            </b>
                            <Pill
                              tone={statusMeta.tone}
                              className="px-2 py-px text-[11px] capitalize"
                            >
                              {statusMeta.label}
                            </Pill>
                          </div>
                          <small className="mt-0.5 block truncate text-[12px] text-mu">
                            {tx.counterparty
                              ? shorten(tx.counterparty, 14, 8)
                              : '—'}{' '}
                            · {formatCompactDateTime(tx.createdAt)}
                          </small>
                        </div>
                        <div className="text-right">
                          <b
                            className={cn(
                              'block font-mono text-[13px] font-semibold',
                              isCredit ? 'text-gn' : 'text-tx',
                            )}
                          >
                            {isCredit ? '+' : '−'}
                            {formatAsset(amountNum, sym)} {sym}
                          </b>
                          <small className="block text-[12px] text-mu">
                            {formatAdminFiat(tx.valueUsd, tx.valueNgn, currency)}
                          </small>
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div
                  className={cn(
                    PANEL_CLASS,
                    'px-4 py-8 text-center text-[13px] text-mu',
                  )}
                >
                  No transactions recorded for this user yet.
                </div>
              )}
            </div>
          </div>
        ) : null}
      </section>

      {/* Confirmation dialog for KYC & Role changes */}
      {pendingChange && displayUser ? (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !isMutating)
              setPendingChange(null)
          }}
          className="fixed inset-0 z-70 grid place-items-center bg-[rgba(0,0,0,.7)] p-5 backdrop-blur-[2px]"
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="admin-confirm-title"
            className="w-[min(420px,100%)] animate-fade-up rounded-3xl border border-ln2 bg-s1 p-5 shadow-[0_24px_70px_rgba(0,0,0,.6)]"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3
                  id="admin-confirm-title"
                  className="m-0 text-[18px] font-bold text-tx"
                >
                  {pendingChange.kind === 'kyc'
                    ? 'Confirm KYC status change'
                    : 'Confirm account role change'}
                </h3>
                <p className="mt-1 font-mono text-[13px] break-all text-mu">
                  {displayUser.email}
                </p>
              </div>
              <IconButton
                icon="x"
                label="Cancel"
                disabled={isMutating}
                onClick={() => setPendingChange(null)}
              />
            </div>

            <div className="mt-4 flex items-center justify-center gap-3 rounded-2xl border border-ln bg-s2 px-4 py-3.5">
              {pendingChange.kind === 'kyc' ? (
                <>
                  <KycBadge status={pendingChange.from} />
                  <Icon name="arrow" className="size-4 text-mu" />
                  <KycBadge status={pendingChange.to} />
                </>
              ) : (
                <>
                  <RoleBadge role={pendingChange.from} />
                  <Icon name="arrow" className="size-4 text-mu" />
                  <RoleBadge role={pendingChange.to} />
                </>
              )}
            </div>

            <p className="mt-3.5 text-[13px] leading-relaxed text-mu">
              {pendingChange.kind === 'kyc'
                ? 'This immediately updates the user’s identity verification status and affects whether they can move funds.'
                : pendingChange.to === 'admin'
                  ? 'Granting Admin gives this account full access to /admin, all user holdings, transactions, and user access controls.'
                  : 'Demoting this account removes access to /admin immediately.'}
            </p>

            <div className="mt-5 grid grid-cols-2 gap-2.5">
              <Button
                variant="secondary"
                wide
                disabled={isMutating}
                onClick={() => setPendingChange(null)}
              >
                Cancel
              </Button>
              <Button
                variant={
                  (pendingChange.kind === 'role' &&
                    pendingChange.to === 'user') ||
                  (pendingChange.kind === 'kyc' &&
                    pendingChange.to === 'unverified')
                    ? 'danger'
                    : 'primary'
                }
                wide
                disabled={isMutating}
                onClick={confirmPendingChange}
              >
                {isMutating ? (
                  <>
                    <Spinner size="sm" />
                    Saving…
                  </>
                ) : (
                  'Confirm change'
                )}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}
