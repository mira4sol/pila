import { Icon } from '#/components/ui/icon'
import { Skeleton } from '#/components/ui/skeleton'
import { useRates } from '#/hooks/use-rates'
import { formatNumber, timeAgo } from '#/lib/format'
import { useNow } from '#/stores/clock-store'

const CurrencySign = ({ children }: { readonly children: string }) => (
  <i className="mr-0.5 text-mu not-italic">{children}</i>
)

/** Live dollar to naira rate card (`.rate`). */
export const RateCard = () => {
  const rates = useRates()
  const now = useNow()
  return (
    <div className="rounded-card border border-[#232e28] bg-[linear-gradient(115deg,#1a160f_0%,#15161a_48%,#0f2619_100%)] p-[18px]">
      <div className="flex items-center gap-2 text-[13px] font-semibold text-mu">
        <span className="size-2 flex-none animate-live-ping rounded-full bg-gn" />
        Live rate
      </div>
      <div className="mt-3 flex items-center justify-between gap-2 text-[25px] font-light tracking-[-.02em] whitespace-nowrap max-[381px]:text-[21px]">
        <span>
          <CurrencySign>$</CurrencySign>1.00
        </span>
        <span className="grid size-[34px] flex-none place-items-center rounded-full border border-ln2 text-mu">
          <Icon name="arrow" className="size-4" />
        </span>
        <span>
          <CurrencySign>₦</CurrencySign>
          {rates ? (
            <span>
              {rates.usdNgn === null ? '—' : formatNumber(rates.usdNgn, 2)}
            </span>
          ) : (
            <Skeleton className="inline-block h-[0.9em] w-[4.5em] align-middle" />
          )}
        </span>
      </div>
      <small className="mt-2 block text-[13px] text-mu2">
        {rates ? (
          `Updated ${timeAgo(rates.rateAt, now)}`
        ) : (
          <Skeleton className="h-[1.1em] w-28" />
        )}
      </small>
    </div>
  )
}
