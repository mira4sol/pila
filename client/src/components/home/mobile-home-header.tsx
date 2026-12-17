import { Link } from '@tanstack/react-router'
import { Button } from '#/components/ui/button'
import { CIRCLE_BUTTON_CLASS, CircleButton } from '#/components/ui/icon-button'
import { Icon } from '#/components/ui/icon'
import { Skeleton } from '#/components/ui/skeleton'
import { RateCard } from '#/components/wallet/rate-card'
import { useTotalBalance } from '#/hooks/use-total-balance'
import { openDeposit, startScan, startWithdraw } from '#/stores/actions'
import { useUiStore } from '#/stores/ui-store'
import { useWalletStore } from '#/stores/wallet-store'

/** Phone-only top of the home screen: header buttons, balance, actions, rate. */
export const MobileHomeHeader = () => {
  const openSheet = useUiStore((s) => s.openSheet)
  const currency = useWalletStore((s) => s.currency)
  const toggleCurrency = useWalletStore((s) => s.toggleCurrency)
  const showMobileRateCard = useWalletStore((s) => s.showMobileRateCard)
  const total = useTotalBalance()
  return (
    <>
      <div className="flex items-center justify-between dt:hidden">
        <CircleButton
          aria-label="Settings"
          onClick={() => openSheet('settings')}
        >
          <Icon name="gear" />
        </CircleButton>
        <div className="flex gap-2.5">
          <CircleButton aria-label="Pay a Fiber invoice" onClick={startScan}>
            <Icon name="scan" />
          </CircleButton>
          <Link
            to="/app/transactions"
            className={CIRCLE_BUTTON_CLASS}
            aria-label="Transactions"
          >
            <Icon name="clock" />
          </Link>
        </div>
      </div>
      <section className="mt-[22px] mb-6 flex flex-col items-center text-center dt:hidden">
        <button
          type="button"
          onClick={() => openSheet('assets')}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-s2 px-4 text-[13px] font-semibold text-mu"
        >
          View assets <Icon name="chevd" className="size-4" />
        </button>
        <button
          type="button"
          onClick={toggleCurrency}
          aria-label="Total balance, tap to switch currency"
          aria-busy={total === null || undefined}
          className="mt-3.5 text-center text-[clamp(42px,14vw,62px)] leading-[1.05] font-bold tracking-[-.045em]"
        >
          {total ?? (
            <Skeleton className="my-[0.05em] h-[1em] w-[4.2em] rounded-2xl" />
          )}
        </button>
        <div className="mt-2 text-[13px] text-mu2">
          Tap to see it in {currency === 'USD' ? 'naira' : 'dollars'}
        </div>
      </section>
      <div className="mb-3.5 grid grid-cols-2 gap-3 dt:hidden">
        <Button
          onClick={openDeposit}
          className="max-[381px]:px-3 max-[381px]:text-[15px]"
        >
          <Icon name="plus" />
          Deposit
        </Button>
        <Button
          variant="secondary"
          onClick={startWithdraw}
          className="max-[381px]:px-3 max-[381px]:text-[15px]"
        >
          <Icon name="up" />
          Withdraw
        </Button>
      </div>
      {showMobileRateCard ? (
        <div className="dt:hidden">
          <RateCard />
        </div>
      ) : null}
    </>
  )
}
