import { AssetList } from '#/components/assets/asset-list'
import { PageHeader } from '#/components/layout/page-header'
import { CARD_CLASS } from '#/components/ui/card'
import { Icon } from '#/components/ui/icon'
import { cn } from '#/lib/cn'
import { greeting } from '#/lib/format'
import { openDeposit, startWithdraw } from '#/stores/actions'
import type { IconName } from '#/types/icon'
import type { ReactNode } from 'react'

type ActionTileProps = {
  readonly icon: IconName
  readonly title: string
  readonly description: ReactNode
  /** Soft accent tint marking the main action. */
  readonly primary?: boolean
  readonly onClick: () => void
}

const ActionTile = ({
  icon,
  title,
  description,
  primary = false,
  onClick,
}: ActionTileProps) => (
  <button
    type="button"
    onClick={onClick}
    className={cn(
      'flex min-h-[132px] flex-col items-start justify-between gap-[18px] rounded-card border p-5 [transition:transform_.15s,border-color_.15s,filter_.15s] hover:[transform:translateY(-1px)]',
      primary
        ? 'border-[rgba(245,151,58,.28)] bg-acs text-ac hover:border-[rgba(245,151,58,.5)]'
        : 'border-ln bg-s1 hover:border-ln2',
    )}
  >
    <span
      className={cn(
        'grid size-11 place-items-center rounded-[14px]',
        primary ? 'bg-[rgba(245,151,58,.16)]' : 'bg-s3',
      )}
    >
      <Icon name={icon} />
    </span>
    <span>
      <b className="block text-[19px] tracking-[-.01em]">{title}</b>
      <small className="mt-0.5 block text-[13px] text-mu">{description}</small>
    </span>
  </button>
)

/** Desktop-only greeting, asset list and the two action tiles. */
export const DesktopOverview = () => (
  <>
    <PageHeader
      title={greeting()}
      subtitle="Your balances and payments"
      className="max-dt:hidden"
    />
    <div className="grid grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] gap-4 max-dt:hidden">
      <section className={cn(CARD_CLASS, 'p-2')} aria-label="Assets">
        <div className="flex items-baseline justify-between px-3.5 pt-3 pb-1.5">
          <h2>Assets</h2>
        </div>
        <AssetList />
      </section>
      <div className="grid grid-rows-[1fr_1fr] gap-4">
        <ActionTile
          primary
          icon="plus"
          title="Deposit"
          description="Get paid with a QR code, invoice or link"
          onClick={openDeposit}
        />
        <ActionTile
          icon="up"
          title="Withdraw"
          description="To a Pila user, Fiber invoice or bank"
          onClick={startWithdraw}
        />
      </div>
    </div>
  </>
)
