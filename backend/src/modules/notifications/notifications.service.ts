import type { AssetSymbol } from '../../config/assets.js';
import { config } from '../../config/index.js';
import { db } from '../../db/client.js';
import { renderDepositConfirmedEmail } from '../../emails/deposit-confirmed-email.js';
import { sendEmail } from '../../emails/send-email.js';
import { renderWithdrawalConfirmedEmail } from '../../emails/withdrawal-confirmed-email.js';
import type { InvoiceRecord } from '../../repositories/invoices.repository.js';
import type { TransferRecord } from '../../repositories/transfers.repository.js';
import { findUserById } from '../../repositories/users.repository.js';
import { logger } from '../../utils/logger.js';
import { getUserBalances } from '../ledger/ledger.service.js';

const { network } = config.fiber;
const NETWORK_LABEL = `Fiber Network · ${network.charAt(0).toUpperCase()}${network.slice(1)}`;

const balanceOf = async (userId: string, asset: AssetSymbol): Promise<bigint> =>
  (await getUserBalances(db, userId)).find((b) => b.asset === asset)?.balance ?? 0n;

const recipientEmail = async (userId: string): Promise<string> => {
  const user = await findUserById(db, userId);
  if (!user) throw new Error('User not found');
  return user.email;
};

/**
 * Runs a notification without ever throwing: the money movement it reports is already committed,
 * so a mail outage must not surface as a failed deposit or withdrawal. Only ids are logged.
 */
const deliver = async (
  kind: string,
  ids: Record<string, string>,
  send: () => Promise<void>,
): Promise<void> => {
  try {
    await send();
    logger.info({ ...ids, kind }, 'Notification email sent');
  } catch (err) {
    logger.warn(
      { ...ids, kind, err: err instanceof Error ? err.message : String(err) },
      'Notification email failed',
    );
  }
};

/** Call once, after the deposit's credit has committed (creditPaidDeposit returned true). */
export const notifyDepositConfirmed = (deposit: InvoiceRecord): Promise<void> =>
  deliver('deposit_confirmed', { invoiceId: deposit.id }, async () => {
    const [to, newBalance] = await Promise.all([
      recipientEmail(deposit.userId),
      balanceOf(deposit.userId, deposit.asset),
    ]);
    await sendEmail({
      to,
      ...renderDepositConfirmedEmail({
        asset: deposit.asset,
        amount: deposit.amount,
        newBalance,
        depositId: deposit.id,
        paymentHash: deposit.paymentHash,
        confirmedAt: deposit.paidAt ?? new Date(),
        network: NETWORK_LABEL,
      }),
    });
  });

/** Call once, with the transfer returned by the settlement that marked it succeeded. */
export const notifyWithdrawalConfirmed = (transfer: TransferRecord): Promise<void> =>
  deliver('withdrawal_confirmed', { transferId: transfer.id }, async () => {
    const [to, newBalance] = await Promise.all([
      recipientEmail(transfer.senderUserId),
      balanceOf(transfer.senderUserId, transfer.asset),
    ]);
    await sendEmail({
      to,
      ...renderWithdrawalConfirmedEmail({
        asset: transfer.asset,
        amount: transfer.amount,
        fee: transfer.fee,
        newBalance,
        transferId: transfer.id,
        destination: transfer.destination ?? '',
        paymentHash: transfer.fiberPaymentHash,
        confirmedAt: transfer.updatedAt,
        network: NETWORK_LABEL,
      }),
    });
  });
