import { AssetIcon } from '#/components/assets/asset-icon'
import { CodeBox } from '#/components/sheet/parts/panels'
import { SmallQr } from '#/components/sheet/parts/qr'
import { feeText } from '#/components/sheet/parts/withdraw-quote'
import { TxBadge, TxStatusPill } from '#/components/transactions/tx-status'
import { CheckingStatus, TxSteps } from '#/components/transactions/tx-steps'
import { Button, ButtonStack } from '#/components/ui/button'
import { CopyIconButton } from '#/components/ui/copy-button'
import { Icon } from '#/components/ui/icon'
import { SummaryList } from '#/components/ui/summary-list'
import type { SummaryRow } from '#/components/ui/summary-list'
import { Note } from '#/components/ui/typography'
import { useUsdValue } from '#/hooks/use-rates'
import { cn } from '#/lib/cn'
import { CKB_EXPLORER_TX_URL } from '#/lib/constants'
import {
  countdown,
  formatDateTime,
  formatNumber,
  ngn,
  shorten,
  usd,
} from '#/lib/format'
import {
  isIncoming,
  txAmountClass,
  txAmountText,
  txParty,
  txSign,
  txTitle,
} from '#/lib/transactions'
import {
  openDeposit,
  openDepositNearby,
  sharePaymentLink,
} from '#/stores/actions'
import { useNow } from '#/stores/clock-store'
import type { Transaction } from '#/types/wallet'

const referenceRow = (tx: Transaction): SummaryRow => [
  'Reference',
  <span
    key="ref"
    className="inline-flex items-center justify-end gap-0.5 font-mono"
  >
    {shorten(tx.ref, 8, 6)}
    <CopyIconButton value={tx.ref} />
  </span>,
]

const isChainTx = (tx: Transaction): boolean =>
  (tx.kind === 'l1' || tx.kind === 'dl1') && tx.ref.startsWith('0x')

/** Link to the CKB testnet explorer for an on-chain deposit or send. */
const explorerRow = (tx: Transaction): SummaryRow | null =>
  isChainTx(tx)
    ? [
        'Explorer',
        <a
          key="explorer"
          href={`${CKB_EXPLORER_TX_URL}${tx.ref}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 font-semibold text-ac"
        >
          View on Nervos Explorer
        </a>,
      ]
    : null

const DetailHeader = ({ tx }: { readonly tx: Transaction }) => {
  const usdValue = useUsdValue()
  return (
    <div className="pt-1.5 text-center">
      <AssetIcon asset={tx.asset} className="mx-auto size-14">
        <TxBadge tx={tx} size="lg" />
      </AssetIcon>
      <div
        className={cn(
          'mt-3.5 text-[34px] leading-[1.1] font-bold tracking-[-.035em] wrap-anywhere',
          txAmountClass(tx),
        )}
      >
        {txSign(tx)}
        {txAmountText(tx)}
      </div>
      {tx.amount == null ? null : (
        <div className="text-mu">≈ {usd(usdValue(tx.amount, tx.asset))}</div>
      )}
      <TxStatusPill tx={tx} className="mt-3" />
    </div>
  )
}

const Countdown = ({ until }: { readonly until: number }) => {
  const now = useNow()
  return <span>{countdown(until, now)}</span>
}

const OpenInvoiceDetail = ({ tx }: { readonly tx: Transaction }) => (
  <>
    <DetailHeader tx={tx} />
    <p className="mx-0 mt-3.5 mb-2 text-center text-[13px] text-mu">
      Waiting for someone to pay this invoice.
    </p>
    <SmallQr value={tx.party} />
    <CodeBox value={tx.party} />
    <div className="mt-2.5 grid grid-cols-2 gap-2">
      <Button
        variant="secondary"
        wide
        onClick={() => sharePaymentLink(tx.id)}
        data-share
      >
        <Icon name="link" />
        Share link
      </Button>
      <Button variant="secondary" wide onClick={() => openDepositNearby(tx.id)}>
        <Icon name="nearby" />
        Receive nearby
      </Button>
    </div>
    <SummaryList
      rows={[
        ['Created', formatDateTime(tx.ts)],
        ['Expires in', <Countdown key="exp" until={tx.expiresAt ?? tx.ts} />],
        referenceRow(tx),
      ]}
    />
  </>
)

const ExpiredInvoiceDetail = ({ tx }: { readonly tx: Transaction }) => (
  <>
    <DetailHeader tx={tx} />
    <Note>
      Nobody paid this invoice before it expired, so nothing was added. Create a
      new invoice to get paid.
    </Note>
    <SummaryList
      rows={[
        ['Created', formatDateTime(tx.ts)],
        ['Expired', formatDateTime(tx.expiresAt ?? tx.ts)],
        referenceRow(tx),
      ]}
    />
    <ButtonStack>
      <Button wide onClick={openDeposit}>
        Create a new invoice
      </Button>
    </ButtonStack>
  </>
)

const counterparty = (tx: Transaction): string =>
  tx.kind === 'dep'
    ? 'Fiber invoice'
    : tx.kind === 'dl1'
      ? 'Nervos address'
      : tx.kind === 'fct'
        ? 'Pila testnet faucet'
        : txParty(tx).replace(/^(From|To|Invoice) /, '')

const TransactionInfo = ({ tx }: { readonly tx: Transaction }) => {
  const { payout } = tx
  return (
    <>
      <DetailHeader tx={tx} />
      {tx.status === 'pending' ? (
        <>
          <TxSteps tx={tx} />
          <CheckingStatus tx={tx} />
        </>
      ) : tx.status === 'failed' ? (
        <TxSteps tx={tx} />
      ) : null}
      <SummaryList
        rows={[
          ['Type', txTitle(tx)],
          [isIncoming(tx) ? 'From' : 'To', counterparty(tx)],
          ['Date', formatDateTime(tx.ts)],
          [
            'Fee',
            feeText(tx.fee, tx.asset, tx.kind === 'bank' ? 'bank' : null),
          ],
          payout?.country === 'NG'
            ? ['Rate', `$1 = ₦${formatNumber(payout.rate, 2)}`]
            : null,
          payout
            ? [
                'They receive',
                payout.country === 'NG'
                  ? ngn(payout.receive)
                  : usd(payout.receive),
              ]
            : null,
          referenceRow(tx),
          explorerRow(tx),
        ]}
      />
    </>
  )
}

export const detailTitle = (tx: Transaction | undefined): string =>
  tx?.status === 'open' || tx?.status === 'expired'
    ? 'Fiber invoice'
    : 'Transaction'

export const TransactionDetailView = ({ tx }: { readonly tx: Transaction }) => {
  if (tx.status === 'open') return <OpenInvoiceDetail tx={tx} />
  if (tx.status === 'expired') return <ExpiredInvoiceDetail tx={tx} />
  return <TransactionInfo tx={tx} />
}
