import { Fragment } from 'react'
import { PageHeader } from '#/components/layout/page-header'
import { TransactionRow } from '#/components/transactions/transaction-row'
import { Card } from '#/components/ui/card'
import { FilterChip } from '#/components/ui/choice-chip'
import { Icon } from '#/components/ui/icon'
import { SearchField } from '#/components/ui/search-field'
import { TX_FILTERS, filterTransactions, groupByDay } from '#/lib/transactions'
import { useUiStore } from '#/stores/ui-store'
import { useWalletStore } from '#/stores/wallet-store'

const Filters = () => {
  const txs = useWalletStore((s) => s.txs)
  const filter = useUiStore((s) => s.txFilter)
  const query = useUiStore((s) => s.txQuery)
  const setFilter = useUiStore((s) => s.setTxFilter)
  const setQuery = useUiStore((s) => s.setTxQuery)
  return (
    <div className="mx-0 mt-1 mb-2 flex flex-wrap items-center gap-2.5">
      <div className="flex flex-wrap gap-2">
        {TX_FILTERS.map(({ key, label, test }) => (
          <FilterChip
            key={key}
            selected={filter === key}
            onClick={() => setFilter(key)}
          >
            {label}
            <span className="font-medium opacity-70">
              {txs.filter(test).length}
            </span>
          </FilterChip>
        ))}
      </div>
      <SearchField
        id="q"
        placeholder="Search name, asset or reference"
        aria-label="Search transactions"
        value={query}
        onChange={(e) => setQuery(e.currentTarget.value)}
      />
    </div>
  )
}

const NoResults = () => (
  <div className="px-4 py-12 text-center text-mu">
    <div className="mx-auto mt-0 mb-3.5 grid size-[52px] place-items-center rounded-full bg-s2">
      <Icon name="search" />
    </div>
    <b className="mb-1 block text-tx">No transactions found</b>
    Try another search or filter.
  </div>
)

const TransactionGroups = () => {
  const txs = useWalletStore((s) => s.txs)
  const filter = useUiStore((s) => s.txFilter)
  const query = useUiStore((s) => s.txQuery)
  const groups = groupByDay(filterTransactions(txs, filter, query))
  if (!groups.length) return <NoResults />
  return (
    <>
      {groups.map(({ day, items }) => (
        <Fragment key={day}>
          <div className="mx-1 mt-[22px] mb-2 text-[13px] font-semibold text-mu">
            {day}
          </div>
          <Card className="p-1.5">
            {items.map((tx) => (
              <TransactionRow key={tx.id} tx={tx} wide />
            ))}
          </Card>
        </Fragment>
      ))}
    </>
  )
}

export const TransactionsPage = () => (
  <>
    <PageHeader
      title="Transactions"
      subtitle="Every deposit and withdrawal, newest first."
    />
    <Filters />
    <TransactionGroups />
  </>
)
