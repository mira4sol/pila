import type { AssetSymbol } from '../../config/assets.js';
import { config } from '../../config/index.js';
import { db, type Tx } from '../../db/client.js';
import type { User } from '../../db/schema.js';
import { z } from 'zod';
import {
  cancelInvoice,
  findNoRouteReason,
  getOwnPubkey,
  isFiberError,
  normalizePubkey,
  parseInvoice,
  sendPayment,
  type FiberInvoice,
  type SendPaymentInput,
  type SendPaymentTarget,
} from '../../fiber/client.js';
import {
  findInvoiceByPaymentHash,
  lockInvoiceForUpdate,
  markInvoicePaid,
  type InvoiceRecord,
} from '../../repositories/invoices.repository.js';
import {
  findTransferById,
  findActiveTransferByPaymentHash,
  insertTransfer,
  listTransfersForUser,
  markTransferFailed,
  markTransferSucceeded,
  setTransferPaymentHash,
  type TransferRecord,
} from '../../repositories/transfers.repository.js';
import { findUserByEmail, findUserById, findUserEmailsByIds } from '../../repositories/users.repository.js';
import {
  badRequest,
  conflict,
  insufficientFunds,
  invalidDestination,
  isUniqueViolation,
  notFound,
} from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import {
  ensureUserAccounts,
  getAccountId,
  getUserBalances,
  postLedgerTransaction,
} from '../ledger/ledger.service.js';
import { notifyDepositConfirmed, notifyWithdrawalConfirmed } from '../notifications/notifications.service.js';
import type { PostingInput } from '../ledger/ledger.types.js';

export type Transfer = TransferRecord;

export type RecipientRef = { email: string } | { userId: string };

export type ExternalDestination = { invoice: string } | { pubkey: string };

export type SettlementOutcome = { status: 'succeeded'; fee: bigint } | { status: 'failed'; reason: string };

const MAX_REASON_LENGTH = 500;

const assertPositive = (amount: bigint): void => {
  if (amount <= 0n) throw badRequest('Amount must be greater than zero');
};

const findRecipient = async (ref: RecipientRef): Promise<User | undefined> =>
  'email' in ref ? findUserByEmail(db, ref.email) : findUserById(db, ref.userId);

/**
 * Recipients only need an active account, not KYC: receiving creates no off-ramp, and
 * a recipient still has to pass KYC before moving the funds anywhere.
 */
export const createInternalTransfer = async (
  senderId: string,
  input: { asset: AssetSymbol; amount: bigint; recipient: RecipientRef },
): Promise<Transfer> => {
  assertPositive(input.amount);
  const recipient = await findRecipient(input.recipient);
  if (!recipient) throw notFound('Recipient not found');
  if (recipient.id === senderId) throw invalidDestination('You cannot transfer to yourself');
  if (recipient.status !== 'active') throw invalidDestination('Recipient account is not active');

  return db.transaction(async (tx) => {
    const transfer = await insertTransfer(tx, {
      kind: 'internal',
      senderUserId: senderId,
      recipientUserId: recipient.id,
      asset: input.asset,
      amount: input.amount,
      status: 'succeeded',
    });
    await postInternalMove(tx, transfer);
    return transfer;
  });
};

/** Ledger side of every internal transfer: debit the sender, credit the recipient, nothing leaves the node. */
export const postInternalMove = async (
  tx: Tx,
  transfer: Transfer,
  metadata: Record<string, string> = {},
): Promise<void> => {
  const recipientId = transfer.recipientUserId;
  if (recipientId === null) throw new Error(`Internal transfer ${transfer.id} has no recipient`);
  await ensureUserAccounts(tx, transfer.senderUserId);
  await ensureUserAccounts(tx, recipientId);
  const [fromId, toId] = await Promise.all([
    getAccountId(tx, { type: 'user', asset: transfer.asset, userId: transfer.senderUserId }),
    getAccountId(tx, { type: 'user', asset: transfer.asset, userId: recipientId }),
  ]);
  await postLedgerTransaction(tx, {
    type: 'internal_transfer',
    asset: transfer.asset,
    referenceKey: `transfer:${transfer.id}`,
    metadata: { transferId: transfer.id, ...metadata },
    entries: [
      { accountId: fromId, direction: 'debit', amount: transfer.amount },
      { accountId: toId, direction: 'credit', amount: transfer.amount },
    ],
  });
};

export const feeReserveFor = (amount: bigint): bigint => {
  const reserve = (amount * BigInt(config.fiber.maxFeeRatePerThousand) + 999n) / 1000n;
  return reserve > 0n ? reserve : 1n;
};

interface ResolvedDestination {
  destination: string;
  amount: bigint;
  paymentHash: string | null;
  target: SendPaymentTarget;
}

const decodeInvoice = (invoiceAddress: string): Promise<FiberInvoice> =>
  parseInvoice(invoiceAddress).catch((err: unknown) => {
    if (isFiberError(err) && err.outcome === 'rejected')
      throw invalidDestination('Invoice could not be parsed');
    throw err;
  });

/** Decodes an invoice and checks everything that applies whoever issued it. */
const parseCheckedInvoice = async (
  invoiceAddress: string,
  asset: AssetSymbol,
  amount: bigint | undefined,
): Promise<FiberInvoice & { amount: bigint }> => {
  const invoice = await decodeInvoice(invoiceAddress);
  if (invoice.currency !== 'Fibt') throw invalidDestination('Invoice is not for the CKB testnet (Fibt)');
  if (invoice.amount === null || invoice.amount <= 0n)
    throw invalidDestination('Invoice must specify an amount');
  if (amount !== undefined && amount !== invoice.amount) {
    throw invalidDestination('Amount does not match the invoice amount');
  }
  if (invoice.asset !== asset) throw invalidDestination(`Invoice is not payable in ${asset}`);
  if (invoice.expiresAt && invoice.expiresAt.getTime() <= Date.now())
    throw invalidDestination('Invoice has expired');
  return { ...invoice, amount: invoice.amount };
};

export const cancelOnNode = async (paymentHash: string): Promise<void> => {
  let status: Awaited<ReturnType<typeof cancelInvoice>>;
  try {
    status = await cancelInvoice(paymentHash);
  } catch (err) {
    // The node refuses to cancel an invoice that is already Paid or has a payment arriving.
    if (isFiberError(err) && err.outcome === 'rejected') throw conflict('This invoice is already being paid');
    throw err;
  }
  if (status !== 'Cancelled') throw conflict('This invoice is already being paid');
};

/**
 * Pays a deposit invoice that Pila issued to another user as a ledger move: no Fiber payment, no fee.
 * Under a row lock on the deposit, the invoice is cancelled on the node first, so no outside payer can
 * also settle it, and the worker cannot close the deposit in between (its updates wait on the lock).
 * If the transaction fails after the cancel, the deposit stays open and the worker closes it as
 * cancelled on its next sweep; the sender is never charged.
 */
const payPilaInvoice = async (
  senderId: string,
  deposit: InvoiceRecord,
  invoiceAddress: string,
): Promise<Transfer> => {
  if (deposit.userId === senderId) throw invalidDestination('You cannot pay your own deposit invoice');
  if (deposit.status === 'paid') throw invalidDestination('This invoice has already been paid');
  if (deposit.status !== 'open') throw invalidDestination('This invoice can no longer be paid');
  if (deposit.expiresAt.getTime() <= Date.now()) throw invalidDestination('Invoice has expired');
  const recipient = await findUserById(db, deposit.userId);
  if (recipient?.status !== 'active') throw invalidDestination('Recipient account is not active');
  const balance = (await getUserBalances(db, senderId)).find((b) => b.asset === deposit.asset)?.balance ?? 0n;
  // Checked before the cancel so a short balance does not kill the recipient's invoice.
  if (balance < deposit.amount) throw insufficientFunds();

  let transfer: Transfer;
  try {
    transfer = await db.transaction(async (tx) => {
      const locked = await lockInvoiceForUpdate(tx, deposit.id);
      if (locked?.status !== 'open') throw conflict('This invoice is no longer open');
      await cancelOnNode(locked.paymentHash);
      if (!(await markInvoicePaid(tx, locked.id))) throw conflict('This invoice is no longer open');
      const created = await insertTransfer(tx, {
        kind: 'internal',
        senderUserId: senderId,
        recipientUserId: locked.userId,
        destination: invoiceAddress,
        asset: locked.asset,
        amount: locked.amount,
        status: 'succeeded',
        fiberPaymentHash: locked.paymentHash,
      });
      await postInternalMove(tx, created, { invoiceId: locked.id });
      return created;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict('This invoice is already being paid');
    throw err;
  }
  logger.info(
    { transferId: transfer.id, invoiceId: deposit.id, paymentHash: deposit.paymentHash },
    'Pila invoice paid internally',
  );
  // Never rejects; the recipient's deposit is committed whatever happens to the email.
  void notifyDepositConfirmed({ ...deposit, status: 'paid', paidAt: transfer.createdAt });
  return transfer;
};

const resolveKeysend = async (
  pubkey: string,
  asset: AssetSymbol,
  amount: bigint | undefined,
): Promise<ResolvedDestination> => {
  if (amount === undefined) throw badRequest('Amount is required for keysend payments');
  const targetPubkey = normalizePubkey(pubkey);
  if (targetPubkey === (await getOwnPubkey())) {
    throw invalidDestination('Cannot pay our own node; use an internal transfer');
  }
  return { destination: targetPubkey, amount, paymentHash: null, target: { targetPubkey, amount, asset } };
};

const userAndPendingIds = async (
  tx: Tx,
  transfer: Transfer,
): Promise<{ userId: string; pendingId: string }> => {
  const [userId, pendingId] = await Promise.all([
    getAccountId(tx, { type: 'user', asset: transfer.asset, userId: transfer.senderUserId }),
    getAccountId(tx, { type: 'pending_outbound', asset: transfer.asset }),
  ]);
  return { userId, pendingId };
};

/** Moves amount + fee reserve from the sender into pending_outbound while the payment is in flight. */
export const postTransferReserve = async (tx: Tx, transfer: Transfer): Promise<void> => {
  await ensureUserAccounts(tx, transfer.senderUserId);
  const { userId, pendingId } = await userAndPendingIds(tx, transfer);
  const total = transfer.amount + transfer.feeReserve;
  await postLedgerTransaction(tx, {
    type: 'external_transfer_reserve',
    asset: transfer.asset,
    referenceKey: `ext:${transfer.id}:reserve`,
    metadata: { transferId: transfer.id, feeReserve: transfer.feeReserve.toString() },
    entries: [
      { accountId: userId, direction: 'debit', amount: total },
      { accountId: pendingId, direction: 'credit', amount: total },
    ],
  });
};

const reserveExternalTransfer = async (
  senderId: string,
  asset: AssetSymbol,
  resolved: ResolvedDestination,
): Promise<Transfer> => {
  const feeReserve = feeReserveFor(resolved.amount);
  try {
    return await db.transaction(async (tx) => {
      const transfer = await insertTransfer(tx, {
        kind: 'external',
        senderUserId: senderId,
        destination: resolved.destination,
        asset,
        amount: resolved.amount,
        feeReserve,
        status: 'pending',
        fiberPaymentHash: resolved.paymentHash,
      });
      await postTransferReserve(tx, transfer);
      return transfer;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict('This invoice is already being paid');
    throw err;
  }
};

const truncate = (reason: string): string => reason.slice(0, MAX_REASON_LENGTH);

const NO_ROUTE_MESSAGE =
  'Pila has no payment route to this destination right now, so nothing was sent. Try again later or use a different invoice.';

const paymentInput = (target: SendPaymentTarget, maxFeeAmount: bigint): SendPaymentInput => ({
  target,
  maxFeeAmount,
  maxFeeRatePerThousand: config.fiber.maxFeeRatePerThousand,
  timeoutSeconds: config.fiber.paymentTimeoutSeconds,
});

/** Dry-runs the route first, so an unreachable payee is refused before any funds are reserved. */
const assertRoutable = async (resolved: ResolvedDestination): Promise<void> => {
  const reason = await findNoRouteReason(paymentInput(resolved.target, feeReserveFor(resolved.amount)));
  if (reason === null) return;
  logger.warn({ destination: resolved.destination.slice(0, 24), reason }, 'No route to payee; refused');
  throw invalidDestination(NO_ROUTE_MESSAGE);
};

/**
 * Only a definite "not sent" (node rejected it, or the connection was refused) is reversed here.
 * A timeout or garbled response may still have started the payment, so the transfer stays pending
 * with its funds reserved and the settlement worker resolves it from the node's state.
 */
const dispatchPayment = async (transfer: Transfer, target: SendPaymentTarget): Promise<Transfer> => {
  try {
    const payment = await sendPayment(paymentInput(target, transfer.feeReserve));
    if (transfer.fiberPaymentHash === null)
      await setTransferPaymentHash(db, transfer.id, payment.paymentHash);
    logger.info(
      { transferId: transfer.id, paymentHash: payment.paymentHash, status: payment.status },
      'Payment sent',
    );
    return { ...transfer, fiberPaymentHash: payment.paymentHash };
  } catch (err) {
    if (isFiberError(err) && err.outcome !== 'unknown') {
      logger.warn({ transferId: transfer.id, reason: err.rpcMessage }, 'send_payment rejected; reversing');
      const failed = await finalizeExternalTransfer(transfer, { status: 'failed', reason: err.rpcMessage });
      return failed ?? (await getTransferRecord(transfer.id));
    }
    logger.error(
      { err, transferId: transfer.id },
      'send_payment outcome unknown; left pending for the worker',
    );
    return transfer;
  }
};

export const createExternalTransfer = async (
  senderId: string,
  input: { asset: AssetSymbol; amount?: bigint; destination: ExternalDestination },
): Promise<Transfer> => {
  if (input.amount !== undefined) assertPositive(input.amount);
  let resolved: ResolvedDestination;
  if ('invoice' in input.destination) {
    const invoiceAddress = input.destination.invoice;
    const invoice = await parseCheckedInvoice(invoiceAddress, input.asset, input.amount);
    const ownPubkey = await getOwnPubkey();
    const issuedByUs = invoice.payeePubkey === ownPubkey;
    const deposit = await findInvoiceByPaymentHash(db, invoice.paymentHash);
    // A Pila user's deposit invoice: settle it inside the ledger, since a node cannot pay itself.
    if (deposit && (issuedByUs || invoice.payeePubkey === null)) {
      return payPilaInvoice(senderId, deposit, invoiceAddress);
    }
    if (issuedByUs) throw invalidDestination('This invoice was issued by Pila but matches no deposit');
    if (await findActiveTransferByPaymentHash(db, invoice.paymentHash))
      throw conflict('This invoice is already being paid');
    resolved = {
      destination: invoiceAddress,
      amount: invoice.amount,
      paymentHash: invoice.paymentHash,
      target: { invoice: invoiceAddress },
    };
  } else {
    resolved = await resolveKeysend(input.destination.pubkey, input.asset, input.amount);
  }
  await assertRoutable(resolved);
  const transfer = await reserveExternalTransfer(senderId, input.asset, resolved);
  return dispatchPayment(transfer, resolved.target);
};

export interface InvoicePreview {
  invoice: FiberInvoice;
  /** A Pila user's deposit invoice: paid inside the ledger, with no network fee. */
  internal: boolean;
  /** The viewer's own deposit invoice. */
  own: boolean;
  /** Most the network fee can be (reserved up front, the unused part refunded). */
  maxFee: bigint | null;
  /** Why it cannot be paid, in words for the payer; null when it can. */
  problem: string | null;
}

const previewProblem = async (
  invoice: FiberInvoice,
  deposit: InvoiceRecord | undefined,
  flags: { invoiceAddress: string; internal: boolean; own: boolean; issuedByUs: boolean },
): Promise<string | null> => {
  if (invoice.currency !== 'Fibt') return 'This invoice is not for the CKB testnet (Fibt).';
  if (invoice.asset === null) return 'This invoice is for a token Pila does not support.';
  if (invoice.amount === null || invoice.amount <= 0n)
    return 'This invoice has no amount. Ask for one with an amount set.';
  if (invoice.expiresAt && invoice.expiresAt.getTime() <= Date.now())
    return 'This invoice has expired. Ask for a new one.';
  if (flags.own) return 'This is one of your own invoices. Share it with the person paying you instead.';
  if (flags.internal && deposit) {
    if (deposit.status === 'paid') return 'This invoice has already been paid.';
    if (deposit.status !== 'open') return 'This invoice can no longer be paid.';
    return null;
  }
  if (flags.issuedByUs) return 'This invoice was issued by Pila but matches no deposit.';
  if (await findActiveTransferByPaymentHash(db, invoice.paymentHash))
    return 'This invoice is already being paid.';
  const target = { invoice: flags.invoiceAddress };
  if (await findNoRouteReason(paymentInput(target, feeReserveFor(invoice.amount))))
    return 'Pila has no payment route to the node behind this invoice right now, so it can’t be paid from here.';
  return null;
};

/** Reads an invoice for the payer to check before sending; mirrors the checks createExternalTransfer makes. */
export const previewInvoice = async (userId: string, invoiceAddress: string): Promise<InvoicePreview> => {
  const invoice = await decodeInvoice(invoiceAddress);
  const issuedByUs = invoice.payeePubkey === (await getOwnPubkey());
  const deposit = await findInvoiceByPaymentHash(db, invoice.paymentHash);
  const internal = deposit !== undefined && (issuedByUs || invoice.payeePubkey === null);
  const own = internal && deposit.userId === userId;
  const problem = await previewProblem(invoice, deposit, { invoiceAddress, internal, own, issuedByUs });
  const maxFee = invoice.amount === null ? null : internal ? 0n : feeReserveFor(invoice.amount);
  return { invoice, internal, own, maxFee, problem };
};

/** For internal transfers: the other party's email, keyed by transfer id. */
export const counterpartyEmails = async (
  transfers: readonly Transfer[],
  viewerId: string,
): Promise<Map<string, string>> => {
  const otherId = (t: Transfer): string | null =>
    t.kind !== 'internal' ? null : t.senderUserId === viewerId ? t.recipientUserId : t.senderUserId;
  const ids = [...new Set(transfers.map(otherId).filter((id): id is string => id !== null))];
  const emails = await findUserEmailsByIds(db, ids);
  const byTransfer = new Map<string, string>();
  for (const t of transfers) {
    const email = emails.get(otherId(t) ?? '');
    if (email) byTransfer.set(t.id, email);
  }
  return byTransfer;
};

const PUBKEY_PATTERN = /^(0x)?0[23][0-9a-fA-F]{64}$/;
/** Bech32: prefix fibb/fibt/fibd plus the encoded amount digits, the separator 1, then the data part. */
const INVOICE_PATTERN = /^fib[btd]\d*1[02-9ac-hj-np-z]+$/i;
const emailSchema = z.email();

export type TransferTarget = { email: string } | { invoice: string } | { pubkey: string };

/** Works out what the user typed in the "send to" field. */
export const classifyTarget = (to: string): TransferTarget => {
  const value = to.trim();
  if (emailSchema.safeParse(value).success) return { email: value.toLowerCase() };
  if (INVOICE_PATTERN.test(value)) return { invoice: value };
  if (PUBKEY_PATTERN.test(value)) return { pubkey: value };
  throw invalidDestination(
    'Enter a Pila email, a Fiber invoice, a Fiber node public key or a Nervos testnet address',
  );
};

/**
 * One entry point for sending. An email, or a deposit invoice Pila issued to another user, is settled
 * inside the ledger; any other invoice or a node pubkey is paid over Fiber.
 */
export const createTransfer = async (
  senderId: string,
  input: { asset: AssetSymbol; amount?: bigint; to: string },
): Promise<Transfer> => {
  const target = classifyTarget(input.to);
  if ('email' in target) {
    if (input.amount === undefined) throw badRequest('Amount is required when sending to an email');
    return createInternalTransfer(senderId, {
      asset: input.asset,
      amount: input.amount,
      recipient: { email: target.email },
    });
  }
  return createExternalTransfer(senderId, { asset: input.asset, amount: input.amount, destination: target });
};

const getTransferRecord = async (id: string): Promise<Transfer> => {
  const transfer = await findTransferById(db, id);
  if (!transfer) throw notFound('Transfer not found');
  return transfer;
};

export const getTransferForUser = async (userId: string, id: string): Promise<Transfer> => {
  const transfer = await findTransferById(db, id);
  if (!transfer || (transfer.senderUserId !== userId && transfer.recipientUserId !== userId)) {
    throw notFound('Transfer not found');
  }
  return transfer;
};

export const listTransfers = async (
  userId: string,
  options: { limit: number; before?: Date },
): Promise<Transfer[]> => listTransfersForUser(db, userId, options);

const nonZero = (entries: PostingInput[]): PostingInput[] => entries.filter((entry) => entry.amount > 0n);

/**
 * If the node reports a fee above our reserve (it should enforce max_fee_amount, so this means a
 * node bug) we charge the user only the reserve they authorised. The excess is not booked, so
 * node_float in the ledger exceeds the node's real balance by that amount and reconciliation flags it.
 */
const settle = async (tx: Tx, transfer: Transfer, actualFee: bigint): Promise<Transfer | undefined> => {
  const chargedFee = actualFee > transfer.feeReserve ? transfer.feeReserve : actualFee;
  if (chargedFee !== actualFee) {
    logger.error(
      {
        transferId: transfer.id,
        actualFee: actualFee.toString(),
        feeReserve: transfer.feeReserve.toString(),
      },
      'Node fee exceeded the reserved maximum; capping the charged fee',
    );
  }
  const updated = await markTransferSucceeded(tx, transfer.id, chargedFee);
  if (!updated) return undefined;

  const { asset } = transfer;
  const { userId, pendingId } = await userAndPendingIds(tx, transfer);
  const [floatId, feesId] = await Promise.all([
    getAccountId(tx, { type: 'node_float', asset }),
    getAccountId(tx, { type: 'fees', asset }),
  ]);
  const metadata = {
    transferId: transfer.id,
    actualFee: actualFee.toString(),
    chargedFee: chargedFee.toString(),
  };
  await postLedgerTransaction(tx, {
    type: 'external_transfer_settle',
    asset,
    referenceKey: `ext:${transfer.id}:settle`,
    metadata,
    entries: nonZero([
      { accountId: pendingId, direction: 'debit', amount: transfer.amount + transfer.feeReserve },
      { accountId: floatId, direction: 'credit', amount: transfer.amount },
      { accountId: feesId, direction: 'credit', amount: chargedFee },
      { accountId: userId, direction: 'credit', amount: transfer.feeReserve - chargedFee },
    ]),
  });
  if (chargedFee > 0n) {
    await postLedgerTransaction(tx, {
      type: 'fee',
      asset,
      referenceKey: `ext:${transfer.id}:fee`,
      metadata,
      entries: [
        { accountId: feesId, direction: 'debit', amount: chargedFee },
        { accountId: floatId, direction: 'credit', amount: chargedFee },
      ],
    });
  }
  return updated;
};

const reverse = async (tx: Tx, transfer: Transfer, reason: string): Promise<Transfer | undefined> => {
  const updated = await markTransferFailed(tx, transfer.id, truncate(reason));
  if (!updated) return undefined;
  const { userId, pendingId } = await userAndPendingIds(tx, transfer);
  const total = transfer.amount + transfer.feeReserve;
  await postLedgerTransaction(tx, {
    type: 'external_transfer_reverse',
    asset: transfer.asset,
    referenceKey: `ext:${transfer.id}:reverse`,
    metadata: { transferId: transfer.id },
    entries: [
      { accountId: pendingId, direction: 'debit', amount: total },
      { accountId: userId, direction: 'credit', amount: total },
    ],
  });
  return updated;
};

/**
 * Finalizes a pending external transfer once. Returns the updated transfer, or undefined when
 * another worker/request already finalized it (the conditional status update lost the race).
 */
export const finalizeExternalTransfer = async (
  transfer: Transfer,
  outcome: SettlementOutcome,
): Promise<Transfer | undefined> => {
  const updated = await db.transaction((tx) =>
    outcome.status === 'succeeded'
      ? settle(tx, transfer, outcome.fee)
      : reverse(tx, transfer, outcome.reason),
  );
  if (updated) {
    logger.info(
      { transferId: transfer.id, paymentHash: transfer.fiberPaymentHash, status: updated.status },
      'External transfer finalized',
    );
    // Never rejects; the settlement is committed whatever happens to the email.
    if (updated.status === 'succeeded') void notifyWithdrawalConfirmed(updated);
  }
  return updated;
};
