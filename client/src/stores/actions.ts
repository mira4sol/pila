import { userFromEmail } from '#/lib/auth'
import { isValidEmail } from '#/lib/validation'
import { ASSETS, DEFAULT_PAYMENT } from '#/lib/assets'
import { copyText } from '#/lib/clipboard'
import { SAMPLE_CKB_ADDRESS } from '#/lib/constants'
import { HOUR } from '#/lib/format'
import { createSampleInvoice } from '#/lib/invoice'
import { navigateTo } from '#/lib/navigation'
import {
  generateCkbAddress,
  generateInvoice,
  generateSessionId,
} from '#/lib/random'
import {
  createTransaction,
  isIncoming,
  stageFor,
  txAmountText,
  txTitle,
} from '#/lib/transactions'
import type { NewTransaction } from '#/lib/transactions'
import { DESTINATION_ERRORS, isValidAddress, withdrawFee } from '#/lib/withdraw'
import type { WithdrawDestination } from '#/lib/withdraw'
import { useClockStore } from '#/stores/clock-store'
import {
  isInvoiceReady,
  selectRecipient,
  useFlowStore,
} from '#/stores/flow-store'
import type { WithdrawFlow } from '#/stores/flow-store'
import { useUiStore } from '#/stores/ui-store'
import type { SheetView } from '#/stores/ui-store'
import { useSessionStore } from '#/stores/session-store'
import { useUserStore } from '#/stores/user-store'
import { useWalletStore } from '#/stores/wallet-store'
import type { Country, Recipient, Transaction, TxKind } from '#/types/wallet'

const wallet = () => useWalletStore.getState()
const ui = () => useUiStore.getState()
const flow = () => useFlowStore.getState()
const account = () => useUserStore.getState()
const session = () => useSessionStore.getState()

const findTx = (id: string | null): Transaction | undefined =>
  id ? wallet().txs.find((t) => t.id === id) : undefined

const txContext = () => ({
  recipients: wallet().recipients,
  rate: wallet().rate,
})

/* ---------- toasts & clipboard ---------- */

export const notify = ui().showToast

export const copyWithToast = async (value: string): Promise<void> => {
  const copied = await copyText(value)
  notify(
    copied
      ? 'Copied to clipboard'
      : 'Copying is blocked here. Select the text instead.',
  )
}

/* ---------- opening things ---------- */

const showTransaction = (id: string): void => {
  navigateTo('/transactions')
  ui().setSheetTx(id)
  ui().openSheet('detail')
}

const viewAction = (id: string) => ({
  label: 'View',
  run: () => showTransaction(id),
})

let depositToken = 0

export const openDeposit = (): void => {
  depositToken += 1
  flow().resetDeposit()
  ui().openSheet('d-main')
}

export const startWithdraw = (): void => {
  flow().resetWithdraw()
  ui().openSheet('w-pick')
}

/** Phone header scan button: pay an invoice by scanning its QR code. */
export const startScan = (): void => {
  startWithdraw()
  flow().patchWithdraw({ dest: 'inv' })
  ui().goTo('w-inv')
  setTimeout(() => ui().setScannerOpen(true), 360)
}

/** Opens a transaction from a list row. */
export const openTransaction = showTransaction

/** "View transaction" after a payment: same sheet, fresh stack. */
export const viewTransaction = (id: string): void => {
  ui().setSheetTx(id)
  navigateTo('/transactions')
  ui().resetTo('detail')
}

/* ---------- withdraw ---------- */

const DESTINATION_VIEWS: Record<WithdrawDestination, SheetView> = {
  user: 'w-user',
  inv: 'w-inv',
  l1: 'w-l1',
  bank: 'w-bank',
}

export const chooseDestination = (dest: WithdrawDestination): void => {
  flow().patchWithdraw({ dest, locked: false, fixed: false, errors: {} })
  ui().goTo(DESTINATION_VIEWS[dest])
}

export const isDestinationReady = (
  w: WithdrawFlow,
  recipients: readonly Recipient[],
): boolean => {
  switch (w.dest) {
    case 'user':
      return isValidEmail(w.email)
    case 'inv':
      return isInvoiceReady(w)
    case 'l1':
      return isValidAddress(w.address)
    case 'bank':
      return Boolean(selectRecipient(w, recipients))
    case null:
      return false
  }
}

export const continueFromDestination = (): void => {
  const w = flow().withdraw
  if (w.dest === 'inv') {
    if (!isInvoiceReady(w) || w.parsed?.status !== 'ok') {
      if (!w.parsed) flow().setFieldError('invoice', DESTINATION_ERRORS.inv)
      return
    }
    const { meta } = w.parsed
    if (meta.amount != null) {
      flow().patchWithdraw({
        asset: meta.asset,
        locked: true,
        amount: String(meta.amount),
        fixed: true,
      })
      ui().goTo('w-review')
    } else {
      flow().patchWithdraw({
        asset: meta.asset,
        locked: true,
        amount: '',
        fixed: false,
      })
      ui().goTo('w-amt')
    }
    return
  }
  flow().patchWithdraw({ locked: false, fixed: false })
  if (!isDestinationReady(w, wallet().recipients)) {
    if (w.dest === 'user')
      flow().setFieldError('email', DESTINATION_ERRORS.user)
    if (w.dest === 'l1') flow().setFieldError('address', DESTINATION_ERRORS.l1)
    return
  }
  ui().goTo('w-amt')
}

export const applySampleInvoice = (): void => {
  const invoice = createSampleInvoice()
  const { errors } = flow().withdraw
  flow().patchWithdraw({ invoice, errors: { ...errors, invoice: '' } })
  flow().parseInvoice(true)
}

export const applySampleAddress = (): void => {
  const { errors } = flow().withdraw
  flow().patchWithdraw({
    address: SAMPLE_CKB_ADDRESS,
    errors: { ...errors, address: '' },
  })
}

export const fillInvoiceFromScan = (invoice: string): void => {
  const { errors } = flow().withdraw
  flow().patchWithdraw({
    invoice,
    parsed: null,
    errors: { ...errors, invoice: '' },
  })
  flow().parseInvoice(true)
}

export const retryInvoiceRead = (): void => {
  flow().patchWithdraw({ parsed: null })
  flow().parseInvoice(true)
}

export const selectCountry = (country: Country): void => {
  flow().patchWithdraw({ country, recipientQuery: '' })
  if (!selectRecipient(flow().withdraw, wallet().recipients))
    flow().patchWithdraw({ recipientId: null })
}

export const removeRecipient = (id: string): void => {
  const removed = wallet().removeRecipient(id)
  if (!removed) return
  if (flow().withdraw.recipientId === id)
    flow().patchWithdraw({ recipientId: null })
  notify(`Removed ${removed.recipient.name}`, {
    label: 'Undo',
    run: () => wallet().restoreRecipient(removed.recipient, removed.index),
  })
}

export const saveRecipient = (recipient: Recipient): void => {
  wallet().addRecipient(recipient)
  flow().patchWithdraw({ recipientId: recipient.id })
  ui().back()
  notify(`${recipient.name} added`)
}

export const currentWithdrawFee = (): number => {
  const w = flow().withdraw
  return withdrawFee(w.dest, selectRecipient(w, wallet().recipients), w.asset)
}

export const setMaxAmount = (): void => {
  const { asset } = flow().withdraw
  const { decimals } = ASSETS[asset]
  const m = 10 ** decimals
  const max = Math.max(
    0,
    Math.floor((wallet().balances[asset] - currentWithdrawFee()) * m + 1e-9) /
      m,
  )
  flow().patchWithdraw({ amount: max ? max.toFixed(decimals) : '0' })
}

/** Adds a transaction and shows its progress in the open sheet. */
const startTransaction = (input: NewTransaction): void => {
  const tx = {
    ...createTransaction(input, txContext()),
    willFail: wallet().consumeFailNext(),
  }
  wallet().addTransaction(tx)
  ui().setSheetTx(tx.id)
  ui().replaceView('progress', { clearStack: true })
}

const WITHDRAW_DURATION: Record<
  Exclude<WithdrawDestination, 'bank'>,
  number
> = {
  user: 4,
  inv: 6,
  l1: 14,
}

const withdrawParty = (w: WithdrawFlow): string => {
  if (w.dest === 'user') return w.email.trim()
  if (w.dest === 'inv') return w.invoice.trim()
  if (w.dest === 'l1') return w.address.trim()
  return ''
}

export const confirmWithdraw = (): void => {
  const w = flow().withdraw
  if (!w.dest) return
  const amount = parseFloat(w.amount)
  const fee = currentWithdrawFee()
  const recipient = selectRecipient(w, wallet().recipients)
  if (!(amount > 0) || amount + fee > wallet().balances[w.asset] + 1e-12) return
  if (w.dest === 'bank' && !recipient) return
  wallet().adjustBalance(w.asset, -(amount + fee))
  startTransaction({
    kind: w.dest,
    asset: w.asset,
    amount,
    fee,
    status: 'pending',
    elapsed: 0,
    total:
      w.dest === 'bank'
        ? recipient?.country === 'NG'
          ? 60
          : 75
        : WITHDRAW_DURATION[w.dest],
    recipientId: w.dest === 'bank' ? recipient?.id : undefined,
    party: withdrawParty(w),
  })
}

export const retryTransaction = (kind: TxKind): void => {
  if (kind === 'dep' || kind === 'dl1') {
    openDeposit()
    return
  }
  flow().patchWithdraw({ amount: '' })
  ui().openSheet('w-pick')
}

/* ---------- deposit ---------- */

/** Records the deposit invoice as an open transaction (once). */
const recordInvoice = (): Transaction => {
  const d = flow().deposit
  const existing = findTx(d.txId)
  if (existing?.status === 'open') return existing
  const amount = parseFloat(d.amount)
  const tx = createTransaction(
    {
      kind: 'dep',
      asset: d.asset,
      amount: amount > 0 ? amount : null,
      status: 'open',
      party: d.invoice,
      expiresAt: d.expiresAt,
      sessionId: d.sessionId,
    },
    txContext(),
  )
  wallet().addTransaction(tx)
  flow().patchDeposit({ txId: tx.id })
  return tx
}

export const createDepositInvoice = (): void => {
  const d = flow().deposit
  if (d.busy) return
  const token = depositToken
  flow().patchDeposit({ busy: true, createFailed: false })
  setTimeout(() => {
    if (token !== depositToken) return
    flow().patchDeposit({ busy: false })
    const { sheet } = ui()
    if (!sheet.open || sheet.view !== 'd-main') return
    if (wallet().consumeFailNext()) {
      flow().patchDeposit({ createFailed: true })
      return
    }
    const now = Date.now()
    flow().patchDeposit({
      invoice: generateInvoice(flow().deposit.amount),
      sessionId: generateSessionId(),
      expiresAt: now + HOUR,
      checkedAt: now,
      txId: null,
    })
    recordInvoice()
    ui().goTo('d-inv')
  }, 1600)
}

export const copyDepositInvoice = (): void => {
  recordInvoice()
  void copyWithToast(flow().deposit.invoice)
}

const payInvoice = (tx: Transaction): void => {
  wallet().updateTransaction(tx.id, {
    amount: tx.amount ?? DEFAULT_PAYMENT[tx.asset],
    status: 'pending',
    elapsed: 0,
    total: 6,
    stage: 0,
    checkedAt: Date.now(),
    willFail: wallet().consumeFailNext(),
  })
  if (flow().deposit.txId === tx.id) flow().patchDeposit({ txId: null })
  ui().setSheetTx(tx.id)
  if (ui().sheet.open) ui().replaceView('progress', { clearStack: true })
  else ui().openSheet('progress')
}

export const simulateDepositPayment = (): void => payInvoice(recordInvoice())

export const simulateOpenInvoicePayment = (id: string): void => {
  const tx = findTx(id)
  if (tx?.status === 'open') payInvoice(tx)
}

export const simulateOnChainDeposit = (): void => {
  const { asset } = flow().deposit
  startTransaction({
    kind: 'dl1',
    asset,
    amount: DEFAULT_PAYMENT[asset],
    status: 'pending',
    elapsed: 0,
    total: 10,
    party: generateCkbAddress(),
  })
}

/** Opens the payment-link dialog for an open invoice (or the deposit being made). */
export const sharePaymentLink = (txId?: string): void => {
  const tx = txId ? findTx(txId) : undefined
  if (tx) {
    ui().openModal({
      kind: 'share',
      sessionId: tx.sessionId ?? '',
      asset: tx.asset,
      amount: tx.amount,
    })
    return
  }
  recordInvoice()
  const d = flow().deposit
  const amount = parseFloat(d.amount)
  ui().openModal({
    kind: 'share',
    sessionId: d.sessionId,
    asset: d.asset,
    amount: amount > 0 ? amount : null,
  })
}

/* ---------- account ---------- */

export const verifyIdentity = (demoOpen: boolean): void => {
  if (account().kycBusy) return
  account().setDemoOpen(demoOpen)
  account().setKycBusy(true)
  setTimeout(() => {
    account().setKycBusy(false)
    if (wallet().consumeFailNext()) {
      notify('We could not check your ID. Try again.')
      return
    }
    account().setKycVerified(true)
    notify('Identity verified')
  }, 2000)
}

export const setDemoKyc = (verified: boolean): void => {
  account().setKycVerified(verified)
  account().setDemoOpen(true)
  account().setKycBusy(false)
  notify(
    verified ? 'Identity shows as verified' : 'Identity shows as not verified',
  )
}

export const setDemoFailNext = (failNext: boolean): void => {
  wallet().setFailNext(failNext)
  notify(
    failNext ? 'The next transaction will fail' : 'Transactions will succeed',
  )
}

export const confirmLogout = (): void => {
  ui().closeModal()
  if (ui().sheet.open) ui().closeSheet()
  ui().setScannerOpen(false)
  session().signOut()
  navigateTo('/login')
}

/** Called once the emailed code is accepted. Serves sign-up and log-in. */
export const completeSignIn = (email: string): void => {
  const returning = session().knownEmails.includes(email)
  const user = userFromEmail(email)
  session().signIn(email)
  account().setUser(user)
  const first = user.name.split(' ')[0]
  notify(returning ? `Welcome back, ${first}` : `Welcome to Pila, ${first}`)
}

/* ---------- demo tools ---------- */

export const resetDemo = (): void => {
  wallet().reset()
  ui().setTxFilter('all')
  ui().setTxQuery('')
  flow().resetDeposit('sUSD')
  account().resetKyc()
  notify('Sample data reset')
}

export const showEmptyWallet = (): void => {
  wallet().emptyWallet()
  ui().closeSheet()
  notify('Showing an empty wallet', { label: 'Undo', run: resetDemo })
}

export const expireOpenInvoices = (): void => {
  const open = wallet().txs.filter((t) => t.status === 'open')
  const now = Date.now()
  open.forEach((t) => wallet().updateTransaction(t.id, { expiresAt: now }))
  notify(
    open.length
      ? `${open.length} open invoice${open.length > 1 ? 's' : ''} will expire now`
      : 'No open invoices',
  )
}

/* ---------- live updates (every second) ---------- */

const isShowing = (id: string, views: readonly SheetView[]): boolean => {
  const { sheet } = ui()
  return (
    sheet.open &&
    sheet.txId === id &&
    sheet.view !== null &&
    views.includes(sheet.view)
  )
}

const expireInvoice = (tx: Transaction): void => {
  wallet().updateTransaction(tx.id, { status: 'expired' })
  if (flow().deposit.txId === tx.id) {
    flow().patchDeposit({ txId: null })
    const { sheet } = ui()
    if (sheet.open && sheet.view === 'd-inv') {
      ui().setSheetTx(tx.id)
      ui().replaceView('detail', { clearStack: true })
    }
  }
  if (!isShowing(tx.id, ['detail']))
    notify(
      `${tx.amount == null ? 'An' : txAmountText(tx)} invoice expired unpaid`,
      viewAction(tx.id),
    )
}

const finalize = (tx: Transaction): void => {
  const now = Date.now()
  const amount = tx.amount ?? 0
  if (tx.willFail) {
    wallet().updateTransaction(tx.id, { status: 'failed', checkedAt: now })
    if (!isIncoming(tx)) wallet().adjustBalance(tx.asset, amount + tx.fee)
  } else {
    wallet().updateTransaction(tx.id, {
      status: 'success',
      stage: tx.stages.length - 1,
      checkedAt: now,
    })
    if (isIncoming(tx)) wallet().adjustBalance(tx.asset, amount)
  }
  const done = findTx(tx.id)
  if (done && !isShowing(tx.id, ['progress', 'detail']))
    notify(
      `${txTitle(done)} ${done.status === 'success' ? 'completed' : 'failed'}`,
      viewAction(tx.id),
    )
}

const advance = (tx: Transaction, now: number): void => {
  const elapsed = tx.elapsed + 1
  wallet().updateTransaction(tx.id, {
    elapsed,
    checkedAt: elapsed % 3 === 0 ? now : tx.checkedAt,
    stage: stageFor('pending', elapsed, tx.total, tx.stages.length),
  })
  const updated = findTx(tx.id)
  if (updated && elapsed >= tx.total) finalize(updated)
}

let tickCount = 0

export const tick = (): void => {
  tickCount += 1
  const now = Date.now()
  wallet()
    .txs.filter((t) => t.status === 'open' && now >= (t.expiresAt ?? Infinity))
    .forEach(expireInvoice)
  wallet()
    .txs.filter((t) => t.status === 'pending')
    .forEach((t) => advance(t, now))
  const { sheet } = ui()
  if (
    sheet.open &&
    (sheet.view === 'd-main' || sheet.view === 'd-inv') &&
    tickCount % 3 === 0
  )
    flow().patchDeposit({ checkedAt: now })
  if (tickCount % 5 === 0) wallet().driftRate()
  useClockStore.getState().setNow(now)
}
