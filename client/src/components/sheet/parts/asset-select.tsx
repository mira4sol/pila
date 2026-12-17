import { useEffect, useRef } from 'react'
import { AssetIcon } from '#/components/assets/asset-icon'
import { Icon } from '#/components/ui/icon'
import { formatAsset, sortAssetsByBalance } from '#/lib/assets'
import { cn } from '#/lib/cn'
import { useBalances } from '#/hooks/use-balances'
import { useRates } from '#/hooks/use-rates'
import { useUiStore } from '#/stores/ui-store'
import type { AssetSymbol } from '#/types/wallet'

type AssetSelectProps = {
  readonly value: AssetSymbol
  readonly onChange: (asset: AssetSymbol) => void
}

/** Token picker button with a popover list of balances (`.asel`). */
export const AssetSelect = ({ value, onChange }: AssetSelectProps) => {
  const open = useUiStore((s) => s.assetMenuOpen)
  const setOpen = useUiStore((s) => s.setAssetMenuOpen)
  const { balances } = useBalances()
  const rates = useRates()
  const ordered = sortAssetsByBalance(balances, rates?.prices)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const closeOutside = (e: MouseEvent) => {
      if (e.target instanceof Node && !root.current?.contains(e.target))
        setOpen(false)
    }
    document.addEventListener('click', closeOutside)
    return () => document.removeEventListener('click', closeOutside)
  }, [open, setOpen])

  return (
    <div ref={root} className="relative flex-none">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-11 items-center gap-2 rounded-full bg-s3 py-1.5 pr-2.5 pl-1.5 font-bold whitespace-nowrap"
      >
        <AssetIcon asset={value} className="size-[30px]" />
        {value}
        <Icon name="chevd" className="size-4 text-mu" />
      </button>
      <div
        role="listbox"
        hidden={!open}
        className="absolute top-[calc(100%+8px)] right-0 z-5 w-[min(290px,78vw)] rounded-2xl border border-ln2 bg-s3 p-1.5 shadow-[0_20px_40px_rgba(0,0,0,.55)]"
      >
        {ordered.map((asset) => {
          const selected = asset === value
          return (
            <button
              key={asset}
              type="button"
              role="option"
              aria-selected={selected}
              onClick={() => {
                onChange(asset)
                setOpen(false)
              }}
              className={cn(
                'grid min-h-[50px] w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 rounded-xl px-2.5 py-2 hover:bg-ln',
                selected && 'bg-ln',
              )}
            >
              <AssetIcon asset={asset} className="size-8" />
              <span>
                <b>{asset}</b>
                <small className="text-[13px] text-mu">
                  {balances ? formatAsset(balances[asset], asset) : '—'}{' '}
                  available
                </small>
              </span>
              {selected ? <Icon name="check" /> : null}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** Fixed token badge when an invoice sets the token (`.astat`). */
export const AssetBadge = ({ asset }: { readonly asset: AssetSymbol }) => (
  <span className="flex min-h-11 flex-none items-center gap-2 rounded-full bg-s3 px-3 font-bold">
    <AssetIcon asset={asset} className="size-6" />
    {asset}
  </span>
)
