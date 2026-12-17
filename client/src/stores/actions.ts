import { activityId, offrampToTx, transferToTx } from '#/lib/activity'
import { toApiAmount, toApiAsset } from '#/lib/api-assets'
import { ASSETS } from '#/lib/assets'
import { userFromEmail } from '#/lib/auth'
import { copyText } from '#/lib/clipboard'
import { DOJAH_KYC_URL } from '#/lib/env'
import {
  ApiError,
  errorMessage,
  idempotencyKey,
  settleIdempotencyKey,
} from '#/lib/http-client'
import { createDeposit } from '#/lib/http_requests/deposits.request'
import { createKycSession } from '#/lib/http_requests/kyc.request'
import { createOfframp } from '#/lib/http_requests/offramps.request'
import {
  createRecipient,
  deleteRecipient,
} from '#/lib/http_requests/recipients.request'
import {
  createInternalTransfer,
  createTransfer,
} from '#/lib/http_requests/transfers.request'
import { navigateTo } from '#/lib/navigation'
import {
  depositQuery,
  depositsQuery,
  meQuery,
  offrampQuery,
  recipientsQuery,
  refreshMoney,
  transferQuery,
} from '#/lib/queries'
import { queryClient } from '#/lib/query-client'
import { railFor, toRecipient } from '#/lib/recipients'
import { txAmountText, txTitle } from '#/lib/transactions'
import { isValidEmail } from '#/lib/validation'
import {
  readBalances,
  readRecipients,
  readTransaction,
} from '#/lib/wallet-data'
import {
  BANK_WITHDRAW_FEE_RATE,
  DESTINATION_ERRORS,
  bankWithdrawFee,
  isValidAddress,
} from '#/lib/withdraw'
import type { WithdrawDestination } from '#/lib/withdraw'
import { useActivityStore } from '#/stores/activity-store'
import { useClockStore } from '#/stores/clock-store'
import {
  isInvoiceReady,
  selectRecipient,
  useFlowStore,
  withdrawFeeOf,
} from '#/stores/flow-store'
import type { WithdrawFlow } from '#/stores/flow-store'
import { useSessionStore } from '#/stores/session-store'
import { useUiStore } from '#/stores/ui-store'
import type { SheetView } from '#/stores/ui-store'
import { useUserStore } from '#/stores/user-store'
import { useWalletStore } from '#/stores/wallet-store'
import type { AuthSession, CreateRecipientInput } from '#/types/api'
import type { Country, Recipient, Transaction, TxKind } from '#/types/wallet'

const ui = () => useUiStore.getState()
const flow = () => useFlowStore.getState()
const account = () => useUserStore.getState()
const session = () => useSessionStore.getState()
const wallet = () => useWalletStore.getState()
const activity = () => useActivityStore.getState()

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

/** Shows why a request failed; a missing identity check gets a shortcut to start it. */
const notifyError = (error: unknown): void => {
  if (error instanceof ApiError && error.code === 'KYC_REQUIRED') {
    notify('Verify your identity first to move money.', {
      label: 'Verify',
      run: () => ui().openSheet('settings'),
    })
    return
  }
  notify(errorMessage(error))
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
    if (meta.amountText != null) {
      flow().patchWithdraw({
        asset: meta.asset,
        locked: true,
        amount: meta.amountText,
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
  if (!isDestinationReady(w, readRecipients())) {
    if (w.dest === 'user')
      flow().setFieldError('email', DESTINATION_ERRORS.user)
    if (w.dest === 'l1') flow().setFieldError('address', DESTINATION_ERRORS.l1)
    return
  }
  ui().goTo('w-amt')
}

export const fillInvoiceFromScan = (invoice: string): void => {
  const { errors } = flow().withdraw
  flow().patchWithdraw({
    invoice,
    parsed: null,
    errors: { ...errors, invoice: '' },
  })
  flow().parseInvoice()
}

export const retryInvoiceRead = (): void => {
  flow().patchWithdraw({ parsed: null })
  flow().parseInvoice()
}

export const selectCountry = (country: Country): void => {
  flow().patchWithdraw({ country, recipientQuery: '' })
  if (!selectRecipient(flow().withdraw, readRecipients()))
    flow().patchWithdraw({ recipientId: null })
}

/** Undo window for a removal; matches how long a toast with an action stays up. */
const UNDO_MS = 4_600

/** Hides the recipient now and deletes it once the Undo window has passed. */
export const removeRecipient = (id: string): void => {
  const key = recipientsQuery.queryKey
  const list = queryClient.getQueryData(key) ?? []
  const index = list.findIndex((r) => r.id === id)
  if (index < 0) return
  const removed = list[index]
  queryClient.setQueryData(key, (current = []) =>
    current.filter((r) => r.id !== id),
  )
  if (flow().withdraw.recipientId === id)
    flow().patchWithdraw({ recipientId: null })

  const timer = setTimeout(() => {
    deleteRecipient(id)
      .catch((error: unknown) => {
        notify(`Couldn’t remove ${removed.nickname}. ${errorMessage(error)}`)
      })
      .finally(() => void queryClient.invalidateQueries({ queryKey: key }))
  }, UNDO_MS)

  notify(`Removed ${toRecipient(removed).name}`, {
    label: 'Undo',
    run: () => {
      clearTimeout(timer)
      queryClient.setQueryData(key, (current = []) =>
        current.some((r) => r.id === id)
          ? current
          : [...current.slice(0, index), removed, ...current.slice(index)],
      )
    },
  })
}

/** Saves a bank recipient and selects it. Rejects with the API error so the form can show it. */
export const saveRecipient = async (
  input: CreateRecipientInput,
): Promise<void> => {
  const created = await createRecipient(input)
  queryClient.setQueryData(recipientsQuery.queryKey, (current = []) => [
    ...current,
    created,
  ])
  void queryClient.invalidateQueries({ queryKey: recipientsQuery.queryKey })
  const recipient = toRecipient(created)
  flow().patchWithdraw({ recipientId: recipient.id })
  ui().back()
  notify(`${recipient.name} added`)
}

export const currentWithdrawFee = (): number => withdrawFeeOf(flow().withdraw)

export const setMaxAmount = (): void => {
  const { asset, dest } = flow().withdraw
  const balance = readBalances()?.[asset]
  if (balance === undefined) return
  const { decimals } = ASSETS[asset]
  const m = 10 ** decimals
  let max: number
  if (dest === 'bank') {
    max = Math.max(
      0,
      Math.floor((balance / (1 + BANK_WITHDRAW_FEE_RATE)) * m + 1e-9) / m,
    )
    while (max > 0 && max + bankWithdrawFee(max, asset) > balance + 1e-12) {
      max = Math.max(0, Math.round((max - 1 / m) * m) / m)
    }
  } else {
    max = Math.max(
      0,
      Math.floor((balance - currentWithdrawFee()) * m + 1e-9) / m,
    )
  }
  flow().patchWithdraw({ amount: max ? max.toFixed(decimals) : '0' })
}

const WITHDRAW_SCOPE = 'withdraw'

/** Sends the withdrawal and returns it as a Transaction, already cached for the progress view. */
const submitWithdraw = async (
  w: WithdrawFlow,
  recipient: Recipient | undefined,
): Promise<Transaction | null> => {
  const asset = toApiAsset(w.asset)
  const amount = toApiAmount(w.amount)
  switch (w.dest) {
    case 'user': {
      const body = { asset, amount, recipient: { email: w.email.trim() } }
      const transfer = await createInternalTransfer(
        body,
        idempotencyKey(WITHDRAW_SCOPE, body),
      )
      const now = Date.now()
      queryClient.setQueryData(transferQuery(transfer.id).queryKey, transfer)
      activity().upsertTransfer(transfer, now)
      return transferToTx(transfer, now)
    }
    case 'inv': {
      // The invoice carries its own amount; sending one could only disagree.
      const body = { asset, to: w.invoice.trim() }
      const transfer = await createTransfer(
        body,
        idempotencyKey(WITHDRAW_SCOPE, body),
      )
      const now = Date.now()
      queryClient.setQueryData(transferQuery(transfer.id).queryKey, transfer)
      activity().upsertTransfer(transfer, now)
      return transferToTx(transfer, now)
    }
    case 'bank': {
      if (!recipient) return null
      const body = {
        asset,
        amount,
        recipientId: recipient.id,
        rail: railFor(recipient),
      }
      const offramp = await createOfframp(
        body,
        idempotencyKey(WITHDRAW_SCOPE, body),
      )
      const now = Date.now()
      queryClient.setQueryData(offrampQuery(offramp.id).queryKey, offramp)
      activity().upsertOfframp(offramp, now)
      return offrampToTx(offramp, now)
    }
    case 'l1':
    case null:
      return null
  }
}

export const confirmWithdraw = async (): Promise<void> => {
  const w = flow().withdraw
  if (!w.dest || w.submitting) return
  const amount = parseFloat(w.amount)
  const fee = currentWithdrawFee()
  const balance = readBalances()?.[w.asset]
  const recipient = selectRecipient(w, readRecipients())
  if (!(amount > 0)) return
  if (balance !== undefined && amount + fee > balance + 1e-12) return
  if (w.dest === 'bank' && !recipient) return

  flow().patchWithdraw({ submitting: true })
  try {
    const tx = await submitWithdraw(w, recipient)
    settleIdempotencyKey(WITHDRAW_SCOPE)
    if (!tx) return
    void refreshMoney()
    ui().setSheetTx(tx.id)
    ui().replaceView('progress', { clearStack: true })
  } catch (error) {
    settleIdempotencyKey(WITHDRAW_SCOPE, error)
    notifyError(error)
  } finally {
    flow().patchWithdraw({ submitting: false })
  }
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

const DEPOSIT_SCOPE = 'deposit'

export const createDepositInvoice = async (): Promise<void> => {
  const d = flow().deposit
  if (d.busy) return
  const token = depositToken
  const body = { asset: toApiAsset(d.asset), amount: toApiAmount(d.amount) }
  flow().patchDeposit({ busy: true, createError: '' })
  try {
    const deposit = await createDeposit(
      body,
      idempotencyKey(DEPOSIT_SCOPE, body),
    )
    settleIdempotencyKey(DEPOSIT_SCOPE)
    queryClient.setQueryData(depositQuery(deposit.id).queryKey, deposit)
    queryClient.setQueryData(depositsQuery.queryKey, (current = []) => [
      deposit,
      ...current.filter((x) => x.id !== deposit.id),
    ])
    activity().upsertDeposit(deposit, Date.now())
    void queryClient.invalidateQueries({ queryKey: depositsQuery.queryKey })
    // The sheet moved on (closed, or a new deposit started) while this was in flight.
    if (token !== depositToken) return
    flow().patchDeposit({ busy: false })
    const { sheet } = ui()
    if (!sheet.open || sheet.view !== 'd-main') return
    flow().patchDeposit({
      invoice: deposit.invoice,
      sessionId: deposit.shortId ?? '',
      expiresAt: Date.parse(deposit.expiresAt),
      txId: activityId('dep', deposit.id),
    })
    ui().goTo('d-inv')
  } catch (error) {
    settleIdempotencyKey(DEPOSIT_SCOPE, error)
    if (token !== depositToken) return
    flow().patchDeposit({ busy: false, createError: errorMessage(error) })
    if (error instanceof ApiError && error.code === 'KYC_REQUIRED')
      notifyError(error)
  }
}

export const copyDepositInvoice = (): void => {
  void copyWithToast(flow().deposit.invoice)
}

/** Opens the payment-link dialog for an open invoice (or the deposit being made). */
export const sharePaymentLink = (txId?: string): void => {
  const tx = readTransaction(txId ?? flow().deposit.txId)
  const sessionId = tx?.sessionId ?? flow().deposit.sessionId
  if (!sessionId) {
    notify('This invoice has no payment link. Share the invoice instead.')
    return
  }
  const d = flow().deposit
  const amount = tx?.amount ?? parseFloat(d.amount)
  ui().openModal({
    kind: 'share',
    sessionId,
    asset: tx?.asset ?? d.asset,
    amount: amount > 0 ? amount : null,
  })
}

/* ---------- account ---------- */

const KYC_POLL_MS = 4_000

const kycOutcomeMessage = async (): Promise<string | null> => {
  const me = await queryClient.fetchQuery({ ...meQuery, staleTime: 0 })
  switch (me.kycStatus) {
    case 'verified':
      return 'Identity verified'
    case 'failed':
      return 'We could not verify your ID. Try again.'
    case 'pending':
      return 'We are checking your ID. This can take a few minutes.'
    case 'unverified':
      return null
  }
}

/** While the Dojah window is open, refresh the profile; when it closes, report the outcome. */
const watchKycWindow = (popup: Window): void => {
  const id = setInterval(() => {
    if (!popup.closed) {
      void queryClient.invalidateQueries({ queryKey: meQuery.queryKey })
      return
    }
    clearInterval(id)
    account().setKycBusy(false)
    void kycOutcomeMessage()
      .then((message) => message && notify(message))
      .catch(() => undefined)
  }, KYC_POLL_MS)
}

const kycUrl = (referenceId: string): string => {
  const url = new URL(DOJAH_KYC_URL)
  url.searchParams.set('reference_id', referenceId)
  return url.toString()
}

/** Starts a Dojah identity check in a new tab, tied to this user by its reference id. */
export const verifyIdentity = async (): Promise<void> => {
  if (account().kycBusy) return
  // Opened before the request, while the click still counts, so it isn't blocked.
  const popup = window.open('', '_blank')
  account().setKycBusy(true)
  try {
    const { referenceId } = await createKycSession()
    const url = kycUrl(referenceId)
    if (!popup || popup.closed) {
      account().setKycBusy(false)
      notify('Open the identity check to continue.', {
        label: 'Open',
        run: () => void window.open(url, '_blank', 'noopener'),
      })
      return
    }
    popup.opener = null
    popup.location.href = url
    watchKycWindow(popup)
  } catch (error) {
    popup?.close()
    account().setKycBusy(false)
    if (error instanceof ApiError && error.code === 'CONFLICT')
      void queryClient.invalidateQueries({ queryKey: meQuery.queryKey })
    notifyError(error)
  }
}

/** Clears everything that belongs to the signed-in user. */
const endSession = (): void => {
  ui().closeModal()
  if (ui().sheet.open) ui().closeSheet()
  ui().setScannerOpen(false)
  account().setKycBusy(false)
  account().clearProfile()
  wallet().clearWalletData()
  activity().clearActivity()
  flow().resetWithdraw()
  flow().resetDeposit('sUSD')
  ui().setTxFilter('all')
  ui().setTxQuery('')
  session().signOut()
  queryClient.clear()
  navigateTo('/login')
}

export const confirmLogout = (): void => endSession()

/** A signed-in request came back 401: the token expired or was revoked. */
export const expireSession = (): void => {
  if (!session().token) return
  endSession()
  notify('Your session has ended. Log in again.')
}

/** Called once the emailed code is accepted. Serves sign-up and log-in. */
export const completeSignIn = (auth: AuthSession): void => {
  session().signIn(auth.accessToken, auth.expiresIn)
  account().setProfile(auth.user)
  wallet().setOwner(auth.user.id)
  activity().setOwner(auth.user.id)
  queryClient.setQueryData(meQuery.queryKey, auth.user)
  const first = userFromEmail(auth.user.email).name.split(' ')[0]
  notify(
    auth.isNewUser ? `Welcome to Pila, ${first}` : `Welcome back, ${first}`,
  )
}

/* ---------- live updates ---------- */

/** Once a second: relative times and countdowns re-render. Data polling is TanStack Query's job. */
export const tick = (): void => {
  useClockStore.getState().setNow(Date.now())
}

/* ---------- reacting to status changes ---------- */

const isShowing = (id: string, views: readonly SheetView[]): boolean => {
  const { sheet } = ui()
  return (
    sheet.open &&
    sheet.txId === id &&
    sheet.view !== null &&
    views.includes(sheet.view)
  )
}

const isShowingDepositInvoice = (id: string): boolean => {
  const { sheet } = ui()
  return sheet.open && sheet.view === 'd-inv' && flow().deposit.txId === id
}

const onInvoiceExpired = (tx: Transaction): void => {
  if (isShowingDepositInvoice(tx.id)) {
    flow().patchDeposit({ txId: null })
    ui().setSheetTx(tx.id)
    ui().replaceView('detail', { clearStack: true })
  }
  if (!isShowing(tx.id, ['detail']))
    notify(
      `${tx.amount == null ? 'An' : txAmountText(tx)} invoice expired unpaid`,
      viewAction(tx.id),
    )
}

const onFinished = (tx: Transaction): void => {
  if (tx.kind === 'dep' && isShowingDepositInvoice(tx.id)) {
    flow().patchDeposit({ txId: null })
    ui().setSheetTx(tx.id)
    ui().replaceView('progress', { clearStack: true })
  }
  if (!isShowing(tx.id, ['progress', 'detail']))
    notify(
      `${txTitle(tx)} ${tx.status === 'success' ? 'completed' : 'failed'}`,
      viewAction(tx.id),
    )
}

/** A transaction moved on from pending/open: update the sheet and tell the user. */
export const onTransactionSettled = (tx: Transaction): void => {
  if (tx.status === 'expired') onInvoiceExpired(tx)
  else onFinished(tx)
}
