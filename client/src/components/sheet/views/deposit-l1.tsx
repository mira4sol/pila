import { useQuery } from '@tanstack/react-query'
import { CodeBox, WaitingCard } from '#/components/sheet/parts/panels'
import { BrandedQr } from '#/components/sheet/parts/qr'
import { Button } from '#/components/ui/button'
import { LoadError } from '#/components/ui/load-error'
import { LoadingLabel, Skeleton } from '#/components/ui/skeleton'
import { Hint } from '#/components/ui/typography'
import { activityId } from '#/lib/activity'
import { fromApiAsset, toNumber } from '#/lib/api-assets'
import { assetAmount } from '#/lib/assets'
import { timeAgo } from '#/lib/format'
import { errorMessage } from '#/lib/http-client'
import { isL1Off, l1AddressQuery, l1DepositsQuery } from '#/lib/queries'
import { copyWithToast, openTransaction } from '#/stores/actions'
import { useActivityStore } from '#/stores/activity-store'
import { useNow } from '#/stores/clock-store'
import type { L1Deposit } from '#/types/api'

/** Faster than the idle poll: the user is looking at this screen, waiting for their deposit. */
const WATCH_POLL_MS = 5_000

/** Re-announces the watch before the server's 30-minute window runs out. */
const WATCH_RENEW_MS = 10 * 60_000

const L1_OFF_MESSAGE =
  'Nervos address deposits are not available right now. Use a Fiber invoice instead.'

const CheckedAgo = () => {
  const updatedAt = useActivityStore((s) => s.l1DepositsUpdatedAt)
  const now = useNow()
  return (
    <>{`Checked ${timeAgo(updatedAt || now, now)} · we look for new deposits every few seconds`}</>
  )
}

/** The newest deposit still waiting for confirmations, if any. */
const PendingDeposit = ({ deposit }: { readonly deposit: L1Deposit }) => {
  const asset = fromApiAsset(deposit.asset)
  return (
    <>
      <WaitingCard
        title={`${assetAmount(toNumber(deposit.amount) ?? 0, asset)} seen on chain`}
        detail={`Confirming · credited after ${deposit.requiredConfirmations} blocks`}
      />
      <Button
        variant="secondary"
        wide
        className="mt-2"
        onClick={() => openTransaction(activityId('dl1', deposit.id))}
      >
        View deposit
      </Button>
    </>
  )
}

const AddressSkeleton = () => (
  <div className="mt-5 flex flex-col items-center gap-3">
    <LoadingLabel>Loading your deposit address</LoadingLabel>
    <Skeleton className="size-[min(236px,62vw)] rounded-[22px]" />
    <Skeleton className="h-12 w-full" />
  </div>
)

/** Deposit step 2 for L1: the user's own CKB testnet address, watched for incoming cells. */
export const DepositL1View = () => {
  const address = useQuery({
    ...l1AddressQuery,
    refetchInterval: WATCH_RENEW_MS,
  })
  const deposits = useQuery({
    ...l1DepositsQuery,
    refetchInterval: WATCH_POLL_MS,
    enabled: address.isSuccess,
  })
  const pending = deposits.data?.find((d) => d.status === 'pending')

  if (address.isPending) return <AddressSkeleton />
  if (address.isError)
    return (
      <LoadError
        message={
          isL1Off(address.error)
            ? L1_OFF_MESSAGE
            : errorMessage(
                address.error,
                'Could not load your deposit address.',
              )
        }
        onRetry={() => void address.refetch()}
      />
    )

  const { address: value, requiredConfirmations } = address.data
  return (
    <>
      <BrandedQr
        value={value}
        asset="CKB"
        label="QR code for your Nervos deposit address"
      />
      <p className="text-center text-[13px] text-mu">
        Scan with any Nervos testnet wallet
      </p>
      <CodeBox value={value} wrap onCopy={() => void copyWithToast(value)} />
      {pending ? (
        <PendingDeposit deposit={pending} />
      ) : (
        <WaitingCard title="Waiting for a deposit" detail={<CheckedAgo />} />
      )}
      <Hint className="text-center">
        This address is yours and does not change. Send CKB, sUSD, rUSD or cWBTC
        on the Nervos testnet only. Funds are added after{' '}
        {requiredConfirmations} confirmations.
      </Hint>
    </>
  )
}
