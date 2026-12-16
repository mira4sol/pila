import { ContinueFooter } from '#/components/sheet/parts/continue-footer'
import { Avatar } from '#/components/ui/avatar'
import { LinkButton } from '#/components/ui/button'
import { Icon } from '#/components/ui/icon'
import { IconButton } from '#/components/ui/icon-button'
import { SearchField } from '#/components/ui/search-field'
import { Segmented } from '#/components/ui/segmented'
import { Spinner } from '#/components/ui/spinner'
import { Label } from '#/components/ui/typography'
import { useRecipients } from '#/hooks/use-recipients'
import { activateOnKey } from '#/lib/a11y'
import { cn } from '#/lib/cn'
import { recipientAccountLine } from '#/lib/withdraw'
import { removeRecipient, selectCountry } from '#/stores/actions'
import { useFlowStore } from '#/stores/flow-store'
import { useUiStore } from '#/stores/ui-store'
import type { Country, Recipient } from '#/types/wallet'

const COUNTRY_OPTIONS = [
  { value: 'NG', label: 'Nigeria · NGN' },
  { value: 'US', label: 'United States · USD' },
] as const satisfies readonly { value: Country; label: string }[]

const EMPTY_BOX =
  'rounded-2xl border border-ln px-4 py-[22px] text-center text-[14px] text-mu'

type RecipientRowProps = {
  readonly recipient: Recipient
  readonly selected: boolean
  readonly onSelect: () => void
}

const RecipientRow = ({ recipient, selected, onSelect }: RecipientRowProps) => (
  <div
    role="radio"
    aria-checked={selected}
    tabIndex={0}
    onClick={onSelect}
    onKeyDown={activateOnKey(onSelect)}
    className={cn(
      'grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-2.5 rounded-2xl border py-2.5 pr-3.5 pl-3 [transition:border-color_.15s] not-first:mt-2',
      selected
        ? 'border-ac [background:linear-gradient(var(--color-acs),var(--color-acs)),var(--color-s2)]'
        : 'border-ln bg-s2 hover:border-ln2',
    )}
  >
    <Avatar name={recipient.name} />
    <span>
      <b className="block truncate font-semibold">{recipient.name}</b>
      <small className="block truncate text-[13px] text-mu">
        {recipientAccountLine(recipient)}
      </small>
    </span>
    <IconButton
      icon="trash"
      variant="remove"
      label={`Remove ${recipient.name}`}
      onClick={(e) => {
        e.stopPropagation()
        removeRecipient(recipient.id)
      }}
    />
    <span
      className={cn(
        'size-[22px] rounded-full [transition:border_.15s]',
        selected ? 'border-[7px] border-ac' : 'border-2 border-ln2',
      )}
    />
  </div>
)

const RecipientList = () => {
  const country = useFlowStore((s) => s.withdraw.country)
  const selectedId = useFlowStore((s) => s.withdraw.recipientId)
  const query = useFlowStore((s) => s.withdraw.recipientQuery)
  const patch = useFlowStore((s) => s.patchWithdraw)
  const { recipients, isLoading, isError, retry } = useRecipients()
  const forCountry = recipients.filter((r) => r.country === country)
  const q = query.trim().toLowerCase()
  const matches = q
    ? forCountry.filter((r) =>
        [r.name, r.bank, r.acct, r.country === 'US' ? r.method : '']
          .join(' ')
          .toLowerCase()
          .includes(q),
      )
    : forCountry

  if (isLoading)
    return (
      <div
        role="status"
        className={cn(EMPTY_BOX, 'flex items-center justify-center gap-2')}
      >
        <Spinner size="sm" className="text-ac" />
        Loading your recipients…
      </div>
    )
  if (isError)
    return (
      <div role="alert" className={EMPTY_BOX}>
        We couldn’t load your recipients.{' '}
        <LinkButton className="m-0" onClick={retry}>
          Try again
        </LinkButton>
      </div>
    )

  return (
    <>
      {forCountry.length > 1 ? (
        <SearchField
          id="rq"
          variant="sheet"
          placeholder="Search name, bank or account"
          aria-label="Search recipients"
          value={query}
          onChange={(e) => patch({ recipientQuery: e.currentTarget.value })}
        />
      ) : null}
      <div role="radiogroup" aria-label="Recipients">
        {!forCountry.length ? (
          <div className={EMPTY_BOX}>
            No {country === 'NG' ? 'Nigerian' : 'US'} recipients yet. Tap Add
            new to add one.
          </div>
        ) : !matches.length ? (
          <div className={EMPTY_BOX}>No recipients match “{query.trim()}”.</div>
        ) : (
          matches.map((r) => (
            <RecipientRow
              key={r.id}
              recipient={r}
              selected={selectedId === r.id}
              onSelect={() => patch({ recipientId: r.id })}
            />
          ))
        )}
      </div>
    </>
  )
}

export const WithdrawBankView = () => {
  const country = useFlowStore((s) => s.withdraw.country)
  const goTo = useUiStore((s) => s.goTo)
  return (
    <>
      <Label>Country</Label>
      <Segmented
        label="Country"
        options={COUNTRY_OPTIONS}
        value={country}
        onChange={selectCountry}
      />
      <div className="mx-0.5 mt-[18px] mb-2 flex items-center justify-between gap-2.5">
        <span className="block text-[14px] font-semibold text-mu">
          Send to{' '}
          <span className="font-medium text-mu">
            · {country === 'NG' ? 'bank transfer' : 'ACH or wire'}
          </span>
        </span>
        <button
          type="button"
          onClick={() => goTo('w-bank-add')}
          className="inline-flex min-h-9 flex-none items-center gap-1.5 rounded-full bg-acs px-3.5 text-[14px] font-bold text-ac"
        >
          <Icon name="plus" className="size-4" strokeWidth={2.4} />
          Add new
        </button>
      </div>
      <RecipientList />
      <ContinueFooter />
    </>
  )
}
