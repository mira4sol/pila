import { AssetGlyph, AssetIcon } from '#/components/assets/asset-icon'
import { Button } from '#/components/ui/button'
import { Icon } from '#/components/ui/icon'
import { ROW_SUB, ROW_TITLE } from '#/components/ui/list-row'
import { LoadError } from '#/components/ui/load-error'
import { AssetRowsSkeleton } from '#/components/ui/row-skeletons'
import { useBalances } from '#/hooks/use-balances'
import { useMoney } from '#/hooks/use-money'
import { useRates, useUsdValue } from '#/hooks/use-rates'
import {
  ASSETS,
  ASSET_ORDER,
  formatAsset,
  hasAnyAsset,
  sortAssetsByBalance,
} from '#/lib/assets'
import { cn } from '#/lib/cn'
import { openDeposit } from '#/stores/actions'
import type { AssetSymbol } from '#/types/wallet'

type AssetRowProps = {
  readonly asset: AssetSymbol
  readonly balance: number
}

const AssetRow = ({ asset, balance }: AssetRowProps) => {
  const money = useMoney()
  const usdValue = useUsdValue()
  const change = useRates()?.changes[asset] ?? null
  const info = ASSETS[asset]
  const up = change !== null && change >= 0
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3.5 rounded-[14px] px-3.5 py-3 hover:bg-s2">
      <AssetIcon asset={asset} />
      <span>
        <b className={ROW_TITLE}>{asset}</b>
        <small className={ROW_SUB}>{info.full}</small>
      </span>
      <span className="text-right">
        <b className={ROW_TITLE}>{money(usdValue(balance, asset))}</b>
        <small className={ROW_SUB}>
          {formatAsset(balance, asset)} {asset}
          {change === null ? null : (
            <>
              {' · '}
              <span className={up ? 'text-gn' : 'text-rd'}>
                {up ? '+' : ''}
                {change.toFixed(2)}%
              </span>
            </>
          )}
        </small>
      </span>
    </div>
  )
}

const FLOAT_POSITIONS = [
  'top-10 left-1.5',
  'top-2 left-[42px] [animation-delay:.4s]',
  'top-1 left-[108px] [animation-delay:.8s]',
  'top-9 left-[144px] [animation-delay:1.2s]',
] as const

const EmptyWalletArt = () => (
  <div className="relative mx-auto mt-1 mb-3 h-32 w-[180px]" aria-hidden="true">
    {ASSET_ORDER.map((asset, i) => (
      <span
        key={asset}
        className={cn(
          'absolute size-[30px] animate-float opacity-50 saturate-[.35]',
          FLOAT_POSITIONS[i],
        )}
      >
        <AssetGlyph asset={asset} />
      </span>
    ))}
    <svg
      className="absolute bottom-0 left-[30px] z-1 h-[90px] w-[120px]"
      viewBox="0 0 120 90"
    >
      <path
        className="fill-none stroke-ln2 stroke-[1.5] [stroke-dasharray:3_4] [stroke-linecap:round]"
        d="M60 4v10"
      />
      <path
        className="fill-acs stroke-ac stroke-[1.5]"
        d="M20 24 76 8c6-1.7 10 1 11.4 6L90 24z"
      />
      <rect
        className="fill-s3 stroke-ln2 stroke-[1.5]"
        x="8"
        y="22"
        width="104"
        height="64"
        rx="14"
      />
      <rect
        className="fill-s2 stroke-ln2 stroke-[1.5]"
        x="74"
        y="42"
        width="38"
        height="24"
        rx="9"
      />
      <circle className="fill-ac" cx="87" cy="54" r="4" />
    </svg>
  </div>
)

const EmptyAssets = () => (
  <div className="px-4 pt-[18px] pb-[22px] text-center">
    <EmptyWalletArt />
    <b className="block text-[17px] font-bold text-tx">No assets yet</b>
    <p className="mx-auto mt-1 mb-4 max-w-[280px] text-[14px] leading-normal text-mu">
      Deposit sUSD, rUSD, cWBTC or CKB and your balances will show up here.
    </p>
    <Button size="sm" onClick={openDeposit}>
      <Icon name="plus" />
      Make a deposit
    </Button>
  </div>
)

/** Asset balances, or an illustrated empty state when the wallet is empty. */
export const AssetList = () => {
  const { balances, isLoading, isError, retry } = useBalances()
  const rates = useRates()
  if (isLoading)
    return (
      <AssetRowsSkeleton count={ASSET_ORDER.length} label="Loading balances" />
    )
  if (isError || !balances)
    return (
      <LoadError message="We couldn’t load your balances." onRetry={retry} />
    )
  if (!hasAnyAsset(balances)) return <EmptyAssets />
  const ordered = sortAssetsByBalance(balances, rates?.prices)
  return (
    <>
      {ordered.map((asset) => (
        <AssetRow key={asset} asset={asset} balance={balances[asset]} />
      ))}
    </>
  )
}
