import { AssetIcon } from '#/components/assets/asset-icon'
import {
  TxBadge,
  TxStatusLine,
  TxStatusPill,
} from '#/components/transactions/tx-status'
import { CopyIconButton } from '#/components/ui/copy-button'
import { ROW_DIVIDER, ROW_SUB, ROW_TITLE } from '#/components/ui/list-row'
import { activateOnKey } from '#/lib/a11y'
import { cn } from '#/lib/cn'
import { formatTime, shorten } from '#/lib/format'
import {
  isLive,
  txAmountClass,
  txAmountText,
  txParty,
  txSign,
  txTitle,
} from '#/lib/transactions'
import { openTransaction } from '#/stores/actions'
import type { Transaction } from '#/types/wallet'

const rowTone = (tx: Transaction): string => {
  if (tx.status === 'failed')
    return 'bg-[linear-gradient(90deg,rgba(255,93,85,.07),transparent_60%)] shadow-[inset_3px_0_0_var(--color-rd)]'
  if (tx.status === 'expired')
    return 'bg-[linear-gradient(90deg,rgba(142,145,155,.07),transparent_60%)] shadow-[inset_3px_0_0_var(--color-mu2)]'
  return 'hover:bg-s2'
}

type TransactionRowProps = {
  readonly tx: Transaction
  /** Desktop table layout with time and status columns. */
  readonly wide?: boolean
}

export const TransactionRow = ({ tx, wide = false }: TransactionRowProps) => {
  const title = txTitle(tx)
  const open = () => openTransaction(tx.id)
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={title}
      onClick={open}
      onKeyDown={activateOnKey(open)}
      className={cn(
        'relative grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3.5 rounded-[14px] p-3 max-dt:py-4',
        wide && 'dt:grid-cols-[auto_minmax(0,1.5fr)_100px_130px_minmax(0,1fr)]',
        ROW_DIVIDER,
        rowTone(tx),
      )}
    >
      <AssetIcon asset={tx.asset}>
        <TxBadge tx={tx} />
      </AssetIcon>
      <span>
        <b className={ROW_TITLE}>{title}</b>
        <small className={cn(ROW_SUB, 'max-dt:mt-1', wide && 'dt:hidden')}>
          <TxStatusLine tx={tx} />
        </small>
        {wide ? (
          <small className={cn(ROW_SUB, 'hidden dt:block')}>
            {isLive(tx) ? <TxStatusLine tx={tx} /> : txParty(tx)}
          </small>
        ) : null}
      </span>
      {wide ? (
        <>
          <span className="hidden text-mu dt:block">{formatTime(tx.ts)}</span>
          <span className="hidden dt:block">
            <TxStatusPill tx={tx} />
          </span>
        </>
      ) : null}
      <span className="text-right">
        <b className={cn(ROW_TITLE, txAmountClass(tx))}>
          {txSign(tx)}
          {txAmountText(tx)}
        </b>
        {/* The reference crowds narrow rows; phones see it in the detail view. */}
        <small className="hidden items-center justify-end gap-0.5 overflow-hidden font-mono text-[13px] text-ellipsis whitespace-nowrap text-mu dt:inline-flex">
          {shorten(tx.ref)}
          <CopyIconButton value={tx.ref} />
        </small>
      </span>
    </div>
  )
}
