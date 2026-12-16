import { cn } from '#/lib/cn'
import { useWalletStore } from '#/stores/wallet-store'
import type { DisplayCurrency } from '#/types/wallet'

const CURRENCIES: readonly DisplayCurrency[] = ['USD', 'NGN']

/** USD / NGN switch for how balances are shown (`.cur`). */
export const CurrencyToggle = () => {
  const currency = useWalletStore((s) => s.currency)
  const setCurrency = useWalletStore((s) => s.setCurrency)
  return (
    <div
      className="flex rounded-full bg-s3 p-[3px]"
      role="group"
      aria-label="Show balance in"
    >
      {CURRENCIES.map((c) => (
        <button
          key={c}
          type="button"
          aria-pressed={currency === c}
          onClick={() => setCurrency(c)}
          className={cn(
            'min-h-[30px] rounded-full px-[11px] py-1 text-[13px] font-semibold',
            currency === c ? 'bg-ln2 text-tx' : 'text-mu',
          )}
        >
          {c}
        </button>
      ))}
    </div>
  )
}
