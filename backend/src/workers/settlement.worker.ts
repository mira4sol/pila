import { config } from '../config/index.js';
import { db } from '../db/client.js';
import { fiberRejected, getInvoice, getPayment, isPaymentNotFound } from '../fiber/client.js';
import { creditPaidDeposit } from '../modules/deposits/deposits.service.js';
import { notifyDepositConfirmed } from '../modules/notifications/notifications.service.js';
import { ensureSystemAccounts } from '../modules/ledger/ledger.service.js';
import { finalizeExternalTransfer, type Transfer } from '../modules/transfers/transfers.service.js';
import {
  listOpenInvoices,
  markInvoiceClosed,
  type InvoiceRecord,
} from '../repositories/invoices.repository.js';
import { listPendingExternalTransfers } from '../repositories/transfers.repository.js';
import { logger } from '../utils/logger.js';

const BATCH_SIZE = 100;
/** Clock-skew allowance before we expire an invoice the node still reports as Open. */
const INVOICE_EXPIRY_GRACE_MS = 60_000;
/**
 * A pending transfer whose payment hash the node has never seen after this long cannot be in
 * flight: send_payment (bounded by the RPC timeout) has long since returned or failed.
 */
const PAYMENT_NOT_FOUND_AFTER_MS = config.fiber.paymentTimeoutSeconds * 1000 + 120_000;

const processInvoice = async (invoice: InvoiceRecord): Promise<void> => {
  const pastGrace = Date.now() > invoice.expiresAt.getTime() + INVOICE_EXPIRY_GRACE_MS;
  let status: Awaited<ReturnType<typeof getInvoice>>['status'];
  try {
    ({ status } = await getInvoice(invoice.paymentHash));
  } catch (err) {
    if (!fiberRejected(err, /invoice not found/i) || !pastGrace) throw err;
    status = 'Expired';
  }

  if (status === 'Paid') {
    if (await creditPaidDeposit(invoice)) {
      logger.info(
        { invoiceId: invoice.id, paymentHash: invoice.paymentHash, asset: invoice.asset },
        'Deposit credited',
      );
      // Never rejects; the credit above is committed whatever happens to the email.
      void notifyDepositConfirmed(invoice);
    }
    return;
  }
  if (status === 'Expired' || status === 'Cancelled' || (status === 'Open' && pastGrace)) {
    const closedAs = status === 'Cancelled' ? 'cancelled' : 'expired';
    if (await markInvoiceClosed(db, invoice.id, closedAs)) {
      logger.info(
        { invoiceId: invoice.id, paymentHash: invoice.paymentHash, status: closedAs },
        'Deposit closed',
      );
    }
  }
};

const unresolvedKeysends = new Set<string>();

const processTransfer = async (transfer: Transfer): Promise<void> => {
  const ageMs = Date.now() - transfer.createdAt.getTime();
  if (transfer.fiberPaymentHash === null) {
    // Keysend whose send_payment outcome is unknown: the node picks the hash, so we cannot look it
    // up. Funds stay reserved in pending_outbound until an operator reconciles it.
    if (ageMs > PAYMENT_NOT_FOUND_AFTER_MS && !unresolvedKeysends.has(transfer.id)) {
      unresolvedKeysends.add(transfer.id);
      logger.error(
        { transferId: transfer.id },
        'Keysend transfer has no payment hash; manual reconciliation needed',
      );
    }
    return;
  }

  let payment: Awaited<ReturnType<typeof getPayment>>;
  try {
    payment = await getPayment(transfer.fiberPaymentHash);
  } catch (err) {
    if (!isPaymentNotFound(err) || ageMs <= PAYMENT_NOT_FOUND_AFTER_MS) throw err;
    await finalizeExternalTransfer(transfer, {
      status: 'failed',
      reason: 'Payment never reached the Fiber node',
    });
    return;
  }

  if (payment.status === 'Success') {
    await finalizeExternalTransfer(transfer, { status: 'succeeded', fee: payment.fee });
  } else if (payment.status === 'Failed') {
    await finalizeExternalTransfer(transfer, {
      status: 'failed',
      reason: payment.failedError ?? 'Payment failed',
    });
  }
};

const runEach = async <T extends { id: string }>(
  items: T[],
  label: string,
  handler: (item: T) => Promise<void>,
): Promise<void> => {
  for (const item of items) {
    try {
      await handler(item);
    } catch (err) {
      logger.error({ err, id: item.id }, `Settlement worker failed to process ${label}`);
    }
  }
};

const tick = async (): Promise<void> => {
  try {
    await runEach(await listOpenInvoices(db, BATCH_SIZE), 'invoice', processInvoice);
  } catch (err) {
    logger.error({ err }, 'Settlement worker invoice sweep failed');
  }
  try {
    await runEach(await listPendingExternalTransfers(db, BATCH_SIZE), 'transfer', processTransfer);
  } catch (err) {
    logger.error({ err }, 'Settlement worker transfer sweep failed');
  }
};

export const startSettlementWorker = (): { stop: () => Promise<void> } => {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let current: Promise<void> = Promise.resolve();

  const schedule = (): void => {
    if (stopped) return;
    timer = setTimeout(() => {
      current = tick().finally(schedule);
    }, config.worker.pollIntervalMs);
  };

  current = ensureSystemAccounts(db)
    .catch((err: unknown) => {
      logger.error({ err }, 'Could not ensure system ledger accounts');
    })
    .finally(schedule);
  logger.info({ pollIntervalMs: config.worker.pollIntervalMs }, 'Settlement worker started');

  return {
    stop: async (): Promise<void> => {
      stopped = true;
      clearTimeout(timer);
      await current;
    },
  };
};
