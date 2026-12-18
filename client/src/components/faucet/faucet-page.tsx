import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { AssetIcon } from '#/components/assets/asset-icon'
import { PullToRefresh } from '#/components/layout/pull-to-refresh'
import { TransactionRow } from '#/components/transactions/transaction-row'
import { Button } from '#/components/ui/button'
import { Card } from '#/components/ui/card'
import { Icon } from '#/components/ui/icon'
import { LoadError } from '#/components/ui/load-error'
import { Pill } from '#/components/ui/pill'
import { TransactionRowsSkeleton } from '#/components/ui/row-skeletons'
import { Skeleton } from '#/components/ui/skeleton'
import { BlinkDot, Spinner } from '#/components/ui/spinner'
import { useActivity } from '#/hooks/use-activity'
import { useBalances } from '#/hooks/use-balances'
import { useUsdValue } from '#/hooks/use-rates'
import { activityId } from '#/lib/activity'
import { fromApiAsset, toNumber } from '#/lib/api-assets'
import { ASSETS, assetAmount } from '#/lib/assets'
import { cn } from '#/lib/cn'
import { expiryCountdown, formatDateTime, usd } from '#/lib/format'
import {
  errorMessage,
  idempotencyKey,
  settleIdempotencyKey,
} from '#/lib/http-client'
import { claimFaucet } from '#/lib/http_requests/faucet.request'
import {
  FAUCET_STATUS_KEY,
  faucetStatusQuery,
  refreshMoney,
  refreshWalletData,
} from '#/lib/queries'
import { queryClient } from '#/lib/query-client'
import { notify, openTransaction } from '#/stores/actions'
import { useActivityStore } from '#/stores/activity-store'
import { useNow } from '#/stores/clock-store'
import type {
  FaucetAssetStatus,
  FaucetAssetSymbol,
  FaucetStatus,
} from '#/types/api'

const RECENT_FAUCET_COUNT = 8

const ASSET_ACCENTS: Record<FaucetAssetSymbol, string> = {
  SUSD: 'bg-[radial-gradient(circle_at_100%_0%,rgba(39,117,202,.16),transparent_58%)]',
  CKB: 'bg-[radial-gradient(circle_at_100%_0%,rgba(60,198,138,.14),transparent_58%)]',
}

const FaucetHeader = () => (
  <header className="mb-[22px] flex flex-wrap items-end justify-between gap-3 max-dt:mt-[18px] max-dt:mb-4">
    <div>
      <div className="mb-2.5 flex items-center gap-2">
        <Pill tone="pending">
          <BlinkDot />
          Testnet
        </Pill>
      </div>
      <h1>Testnet Faucet</h1>
      <p className="mt-2 text-mu">
        Get faucets to test Pila on testnet. Claim each token once an hour.
      </p>
    </div>
  </header>
)

const FaucetCardSkeleton = () => (
  <Card className="flex flex-col gap-5 p-5">
    <div className="flex items-start justify-between gap-3">
      <div className="flex items-center gap-3">
        <Skeleton className="size-12 rounded-full" />
        <div className="space-y-1.5">
          <Skeleton className="h-5 w-16" />
          <Skeleton className="h-3.5 w-28" />
        </div>
      </div>
      <Skeleton className="h-7 w-24 rounded-full" />
    </div>
    <div className="space-y-2">
      <Skeleton className="h-9 w-36" />
      <Skeleton className="h-4 w-44" />
    </div>
    <Skeleton className="h-[54px] w-full rounded-full" />
  </Card>
)

type FaucetTokenCardProps = {
  readonly item: FaucetAssetStatus
  readonly cooldownSeconds: number
  readonly balance: number | undefined
  readonly claiming: boolean
  readonly onClaim: (asset: FaucetAssetSymbol) => void
}

const FaucetTokenCard = ({
  item,
  cooldownSeconds,
  balance,
  claiming,
  onClaim,
}: FaucetTokenCardProps) => {
  const now = useNow()
  const usdValue = useUsdValue()
  const uiAsset = fromApiAsset(item.asset)
  const amountNum = toNumber(item.amount) ?? 0
  const estimatedUsd = usdValue(amountNum, uiAsset)

  const nextAvailableMs = item.nextAvailableAt
    ? Date.parse(item.nextAvailableAt)
    : null
  const remainingMs =
    nextAvailableMs !== null ? Math.max(0, nextAvailableMs - now) : 0
  const isCoolingDown = remainingMs > 0
  const cooldownMs = Math.max(1, cooldownSeconds * 1000)
  const progressPercent = isCoolingDown
    ? Math.min(100, Math.max(2, ((cooldownMs - remainingMs) / cooldownMs) * 100))
    : 100

  return (
    <Card
      className={cn(
        'relative flex flex-col justify-between gap-5 overflow-hidden p-5 [transition:border-color_.15s,transform_.15s]',
        ASSET_ACCENTS[item.asset],
        !isCoolingDown && 'hover:border-ln2',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <AssetIcon asset={uiAsset} className="size-12" />
          <div>
            <b className="block text-[18px] leading-tight font-bold tracking-[-.01em]">
              {uiAsset}
            </b>
            <small className="mt-0.5 block text-[13px] text-mu">
              {ASSETS[uiAsset].full}
            </small>
          </div>
        </div>
        {isCoolingDown ? (
          <Pill tone="pending">
            <Icon name="clock" className="size-3.5" />
            Cooldown
          </Pill>
        ) : (
          <Pill tone="success">Ready</Pill>
        )}
      </div>

      <div>
        <div className="flex items-baseline gap-2.5">
          <span className="text-[32px] leading-[1.1] font-bold tracking-[-.03em]">
            +{item.amount} {uiAsset}
          </span>
          {estimatedUsd > 0 ? (
            <span className="text-[14px] text-mu">≈ {usd(estimatedUsd)}</span>
          ) : null}
        </div>

        <div className="mt-4 flex items-center justify-between rounded-[14px] border border-ln bg-[rgba(10,11,13,.55)] px-3.5 py-2.5 text-[13px]">
          <span className="text-mu">Your balance</span>
          <b className="font-semibold text-tx">
            {balance === undefined ? (
              <Skeleton className="h-4 w-20" />
            ) : (
              assetAmount(balance, uiAsset)
            )}
          </b>
        </div>
      </div>

      <div className="space-y-3">
        {isCoolingDown && nextAvailableMs !== null ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[12px]">
              <span className="text-mu">
                {item.lastClaimedAt
                  ? `Claimed ${formatDateTime(Date.parse(item.lastClaimedAt))}`
                  : 'Recently claimed'}
              </span>
              <span className="font-mono font-semibold text-ac">
                {expiryCountdown(nextAvailableMs, now)}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-s3">
              <div
                className="h-full rounded-full bg-ac [transition:width_.4s_ease]"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between text-[12px] text-mu">
            <span>
              {item.lastClaimedAt
                ? `Last claimed ${formatDateTime(Date.parse(item.lastClaimedAt))}`
                : 'Once per hour'}
            </span>
          </div>
        )}

        <Button
          wide
          variant={isCoolingDown ? 'secondary' : 'primary'}
          disabled={isCoolingDown || claiming}
          onClick={() => onClaim(item.asset)}
        >
          {claiming ? (
            <>
              <Spinner />
              Claiming {uiAsset}…
            </>
          ) : isCoolingDown && nextAvailableMs !== null ? (
            <>
              <Icon name="clock" className="size-[18px]" />
              Available in {expiryCountdown(nextAvailableMs, now)}
            </>
          ) : (
            <>
              <Icon name="droplet" className="size-[18px]" />
              Claim {item.amount} {uiAsset}
            </>
          )}
        </Button>
      </div>
    </Card>
  )
}

const RecentFaucetClaims = () => {
  const { txs, isLoading } = useActivity()
  const claims = txs
    .filter((tx) => tx.kind === 'fct')
    .slice(0, RECENT_FAUCET_COUNT)

  return (
    <section className="mt-8" aria-label="Recent faucet claims">
      <div className="mx-0.5 mb-2.5 flex items-center justify-between">
        <h2>Recent faucet claims</h2>
        <Link
          to="/app/transactions"
          className="flex min-h-11 items-center gap-0.5 text-[14px] font-semibold text-ac no-underline"
        >
          See all
          <Icon name="chev" className="size-4" />
        </Link>
      </div>
      <Card className="p-1.5">
        {isLoading ? (
          <TransactionRowsSkeleton count={3} label="Loading faucet claims" />
        ) : claims.length ? (
          claims.map((tx) => <TransactionRow key={tx.id} tx={tx} wide />)
        ) : (
          <div className="px-4 py-8 text-center text-[14px] text-mu">
            <div className="mx-auto mb-2.5 grid size-11 place-items-center rounded-full bg-s2 text-mu2">
              <Icon name="droplet" />
            </div>
            <b className="mb-0.5 block font-semibold text-tx">No claims yet</b>
            Your faucet claims will show up here.
          </div>
        )}
      </Card>
    </section>
  )
}

export const FaucetPage = () => {
  const {
    data: status,
    isPending,
    isError,
    refetch,
  } = useQuery(faucetStatusQuery)
  const { balances } = useBalances()
  const [claimingAssets, setClaimingAssets] = useState<
    Readonly<Partial<Record<FaucetAssetSymbol, boolean>>>
  >({})

  const handleClaim = async (asset: FaucetAssetSymbol): Promise<void> => {
    if (claimingAssets[asset]) return
    const scope = `faucet:${asset}`
    setClaimingAssets((prev) => ({ ...prev, [asset]: true }))
    try {
      const response = await claimFaucet(
        asset,
        idempotencyKey(scope, { asset }),
      )
      settleIdempotencyKey(scope)

      const now = Date.now()
      useActivityStore.getState().upsertFaucetClaim(response.claim, now)

      queryClient.setQueryData<FaucetStatus>(FAUCET_STATUS_KEY, (current) => {
        if (!current) return current
        return {
          ...current,
          assets: current.assets.map((entry) =>
            entry.asset === asset
              ? {
                  ...entry,
                  available: false,
                  lastClaimedAt: response.claim.createdAt,
                  nextAvailableAt: response.nextAvailableAt,
                  remainingSeconds: response.cooldownSeconds,
                }
              : entry,
          ),
        }
      })

      void Promise.all([
        refreshMoney(),
        queryClient.invalidateQueries({ queryKey: FAUCET_STATUS_KEY }),
      ])

      const uiAsset = fromApiAsset(asset)
      const txId = activityId('fct', response.claim.id)
      notify(`Claimed ${response.claim.amount} ${uiAsset}`, {
        label: 'View',
        run: () => openTransaction(txId),
      })
    } catch (error) {
      settleIdempotencyKey(scope, error)
      notify(errorMessage(error))
      void queryClient.invalidateQueries({ queryKey: FAUCET_STATUS_KEY })
    } finally {
      setClaimingAssets((prev) => ({ ...prev, [asset]: false }))
    }
  }

  return (
    <PullToRefresh onRefresh={refreshWalletData}>
      <FaucetHeader />

      {isPending ? (
        <div className="grid grid-cols-1 gap-4 dt:grid-cols-2">
          <FaucetCardSkeleton />
          <FaucetCardSkeleton />
        </div>
      ) : isError ? (
        <Card className="p-2">
          <LoadError
            message="We couldn’t load the testnet faucet right now."
            onRetry={() => void refetch()}
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 dt:grid-cols-2">
          {status.assets.map((item) => (
            <FaucetTokenCard
              key={item.asset}
              item={item}
              cooldownSeconds={status.cooldownSeconds}
              balance={balances?.[fromApiAsset(item.asset)]}
              claiming={Boolean(claimingAssets[item.asset])}
              onClaim={(asset) => void handleClaim(asset)}
            />
          ))}
        </div>
      )}

      <RecentFaucetClaims />
    </PullToRefresh>
  )
}
