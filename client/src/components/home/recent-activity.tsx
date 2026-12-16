import { Link } from '@tanstack/react-router'
import { TransactionRow } from '#/components/transactions/transaction-row'
import { Card } from '#/components/ui/card'
import { Icon } from '#/components/ui/icon'
import { useWalletStore } from '#/stores/wallet-store'

const RECENT_COUNT = 6

const NoActivity = () => (
  <div className="px-4 py-7 text-center text-[14px] text-mu">
    <div className="mx-auto mt-0 mb-2.5 grid size-11 place-items-center rounded-full bg-s2 text-mu2">
      <Icon name="clock" />
    </div>
    <b className="mb-0.5 block font-semibold text-tx">No activity yet</b>
    Your deposits and withdrawals will show up here.
  </div>
)

/** Latest transactions with a link to the full list. */
export const RecentActivity = () => {
  const recent = useWalletStore((s) => s.txs).slice(0, RECENT_COUNT)
  return (
    <>
      <div className="mx-0.5 mt-[30px] mb-2.5 flex items-center justify-between">
        <h2>
          <span className="max-dt:hidden">Recent activity</span>
          <span className="dt:hidden">Recent</span>
        </h2>
        <Link
          to="/transactions"
          className="flex min-h-11 items-center gap-0.5 text-[14px] font-semibold text-ac no-underline"
        >
          See all
          <Icon name="chev" className="size-4" />
        </Link>
      </div>
      <Card className="p-1.5">
        {recent.length ? (
          recent.map((tx) => <TransactionRow key={tx.id} tx={tx} />)
        ) : (
          <NoActivity />
        )}
      </Card>
      <p className="mt-[18px] text-center text-[13px] text-mu2">
        Sample balances and activity. Nothing here moves real money.
      </p>
    </>
  )
}
