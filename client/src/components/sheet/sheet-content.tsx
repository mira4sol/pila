import type { ReactNode } from 'react'
import { AddRecipientView } from '#/components/sheet/views/add-recipient'
import { AssetsView } from '#/components/sheet/views/assets'
import {
  DepositInvoiceView,
  DepositMainView,
} from '#/components/sheet/views/deposit'
import { DepositL1View } from '#/components/sheet/views/deposit-l1'
import { DepositNearbyView } from '#/components/sheet/views/deposit-nearby'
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
import {
  WithdrawNearbyConnectView,
  WithdrawNearbyPickView,
} from '#/components/sheet/views/withdraw-nearby'
import { WithdrawPickView } from '#/components/sheet/views/withdraw-pick'
import { WithdrawReviewView } from '#/components/sheet/views/withdraw-review'
import { useTransaction } from '#/hooks/use-activity'
import { isIncoming } from '#/lib/transactions'
import { useFlowStore } from '#/stores/flow-store'
import { useUiStore } from '#/stores/ui-store'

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
  const tx = useTransaction(txId)
  const country = useFlowStore((s) => s.withdraw.country)
  const nearbyMethod = useFlowStore((s) => s.withdraw.nearbyMethod)

  switch (view) {
    case null:
      return EMPTY
    case 'w-pick':
      return { title: 'Withdraw', body: <WithdrawPickView /> }
    case 'w-user':
      return { title: 'Send to Pila user', body: <WithdrawUserView /> }
    case 'w-inv':
      return { title: 'Pay a Fiber invoice', body: <WithdrawInvoiceView /> }
    case 'w-nearby':
      return { title: 'Pay nearby', body: <WithdrawNearbyPickView /> }
    case 'w-nearby-connect':
      return {
        title:
          nearbyMethod === 'nfc' ? 'Pay via NFC' : 'Pay via Bluetooth',
        body: <WithdrawNearbyConnectView />,
      }
    case 'w-l1':
      return { title: 'Send to a Nervos address', body: <WithdrawAddressView /> }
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
    case 'd-l1':
      return { title: 'Your Nervos address', body: <DepositL1View /> }
    case 'd-nearby':
      return { title: 'Receive nearby', body: <DepositNearbyView /> }
  }
}
