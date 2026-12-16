import { Icon } from '#/components/ui/icon'
import { IconTile } from '#/components/ui/icon-tile'
import { Lead } from '#/components/ui/typography'
import { WITHDRAW_OPTIONS } from '#/lib/withdraw'
import type { WithdrawOption } from '#/lib/withdraw'
import { chooseDestination } from '#/stores/actions'

const OptionCard = ({ option }: { readonly option: WithdrawOption }) => (
  <button
    type="button"
    disabled={option.comingSoon}
    aria-disabled={option.comingSoon || undefined}
    onClick={() => chooseDestination(option.id)}
    className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3.5 rounded-[18px] border border-ln bg-s2 p-4 [transition:border-color_.15s] hover:border-[rgba(245,151,58,.6)] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:border-ln"
  >
    <IconTile icon={option.icon} />
    <span>
      <b className="block font-bold">{option.title}</b>
      <small className="mt-0.5 block text-[13px] leading-[1.45] text-mu">
        {option.description}
      </small>
    </span>
    {option.comingSoon ? (
      <span className="rounded-full bg-s3 px-2 py-[3px] text-[11px] font-bold whitespace-nowrap text-mu">
        Coming soon
      </span>
    ) : (
      <Icon name="chev" className="size-5 text-mu" />
    )}
  </button>
)

export const WithdrawPickView = () => (
  <>
    <Lead>Where should the money go?</Lead>
    <div className="flex flex-col gap-2.5 pt-1">
      {WITHDRAW_OPTIONS.map((option) => (
        <OptionCard key={option.id} option={option} />
      ))}
    </div>
  </>
)
