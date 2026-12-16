import type { ReactNode } from 'react'
import { AddRecipientView } from '#/components/sheet/views/add-recipient'
import { AssetsView } from '#/components/sheet/views/assets'
import {
  DepositInvoiceView,
  DepositMainView,
} from '#/components/sheet/views/deposit'
import { ProgressView } from '#/components/sheet/views/progress'
import { SettingsView } from '#/components/sheet/views/settings'
import {
  TransactionDetailView,
  detailTitle,
} from '#/components/sheet/views/transaction-detail'
import { WithdrawAmountView } from '#/components/sheet/views/withdraw-amount'
import { WithdrawBankView } from '#/components/sheet/views/withdraw-bank'
import {
  WithdrawAddressView,
  WithdrawInvoiceView,
  WithdrawUserView,
} from '#/components/sheet/views/withdraw-destination'
import { WithdrawPickView } from '#/components/sheet/views/withdraw-pick'
import { WithdrawReviewView } from '#/components/sheet/views/withdraw-review'
import { isIncoming } from '#/lib/transactions'
import { useFlowStore } from '#/stores/flow-store'
import { useUiStore } from '#/stores/ui-store'
import { useWalletStore } from '#/stores/wallet-store'

type SheetScreen = {
  readonly title: string
  /** Hide the back button (results can't go back). */
  readonly noBack?: boolean
  readonly body: ReactNode
}

const EMPTY: SheetScreen = { title: 'Sheet', body: null }

/** Resolves the current sheet view to its title and body. */
export const useSheetScreen = (): SheetScreen => {
  const view = useUiStore((s) => s.sheet.view)
  const txId = useUiStore((s) => s.sheet.txId)
  const tx = useWalletStore((s) => s.txs.find((t) => t.id === txId))
  const country = useFlowStore((s) => s.withdraw.country)

  switch (view) {
    case null:
      return EMPTY
    case 'w-pick':
      return { title: 'Withdraw', body: <WithdrawPickView /> }
    case 'w-user':
      return { title: 'Send to Pila user', body: <WithdrawUserView /> }
    case 'w-inv':
      return { title: 'Pay a Fiber invoice', body: <WithdrawInvoiceView /> }
    case 'w-l1':
      return { title: 'Send to public address', body: <WithdrawAddressView /> }
    case 'w-bank':
      return { title: 'Withdraw to bank', body: <WithdrawBankView /> }
    case 'w-bank-add':
      return {
        title: country === 'NG' ? 'Add Nigerian recipient' : 'Add US recipient',
        body: <AddRecipientView />,
      }
    case 'w-amt':
      return { title: 'Amount', body: <WithdrawAmountView /> }
    case 'w-review':
      return { title: 'Review', body: <WithdrawReviewView /> }
    case 'progress':
      return {
        title: tx && isIncoming(tx) ? 'Deposit' : 'Withdraw',
        noBack: true,
        body: tx ? <ProgressView tx={tx} /> : null,
      }
    case 'detail':
      return {
        title: detailTitle(tx),
        body: tx ? <TransactionDetailView tx={tx} /> : null,
      }
    case 'assets':
      return { title: 'Assets', body: <AssetsView /> }
    case 'settings':
      return { title: 'Settings', body: <SettingsView /> }
    case 'd-main':
      return { title: 'Deposit', body: <DepositMainView /> }
    case 'd-inv':
      return { title: 'Fiber invoice', body: <DepositInvoiceView /> }
  }
}
