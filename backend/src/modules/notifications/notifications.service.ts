import { config } from '../../config/index.js';
import { db } from '../../db/client.js';
import { renderDepositConfirmedEmail } from '../../emails/deposit-confirmed-email.js';
import { sendEmail } from '../../emails/send-email.js';
import { renderOfframpCompletedEmail } from '../../emails/offramp-completed-email.js';
import { renderWithdrawalConfirmedEmail } from '../../emails/withdrawal-confirmed-email.js';
import type { InvoiceRecord } from '../../repositories/invoices.repository.js';
import type { L1DepositRecord } from '../../repositories/l1.repository.js';
import type { OfframpRecord } from '../../repositories/offramps.repository.js';
import { formatMinorUnits } from '../../utils/money.js';
import { PRICE_DECIMALS } from '../prices/prices.service.js';
import type { TransferRecord } from '../../repositories/transfers.repository.js';
import { findUserById } from '../../repositories/users.repository.js';
import { logger } from '../../utils/logger.js';

const { network } = config.fiber;
const NETWORK_NAME = `${network.charAt(0).toUpperCase()}${network.slice(1)}`;
const NETWORK_LABEL = `Fiber Network · ${NETWORK_NAME}`;
const L1_NETWORK_LABEL = `Nervos Network (Layer 1) · ${NETWORK_NAME}`;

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
    const to = await recipientEmail(deposit.userId);
    await sendEmail({
      to,
      ...renderDepositConfirmedEmail({
        asset: deposit.asset,
        amount: deposit.amount,
        depositId: deposit.id,
        paymentHash: deposit.paymentHash,
        confirmedAt: deposit.paidAt ?? new Date(),
        network: NETWORK_LABEL,
      }),
    });
  });

/** Call once, after the L1 deposit's credit has committed. */
export const notifyL1DepositConfirmed = (deposit: L1DepositRecord): Promise<void> =>
  deliver('deposit_confirmed', { l1DepositId: deposit.id }, async () => {
    const to = await recipientEmail(deposit.userId);
    await sendEmail({
      to,
      ...renderDepositConfirmedEmail({
        asset: deposit.asset,
        amount: deposit.amount,
        depositId: deposit.id,
        paymentHash: deposit.txHash,
        hashLabel: 'Transaction hash',
        confirmedAt: deposit.creditedAt ?? new Date(),
        network: L1_NETWORK_LABEL,
      }),
    });
  });

/** Call once, with the offramp returned by the conditional update that marked it completed. */
export const notifyOfframpCompleted = (offramp: OfframpRecord): Promise<void> =>
  deliver('offramp_completed', { offrampId: offramp.id }, async () => {
    const to = await recipientEmail(offramp.userId);
    const rate = offramp.usdNgnRate;
    await sendEmail({
      to,
      ...renderOfframpCompletedEmail({
        asset: offramp.asset,
        amount: offramp.amount,
        fiatCurrency: offramp.fiatCurrency,
        fiatAmount: offramp.fiatAmount,
        usdValueCents: offramp.usdValueCents,
        // Rounded to kobo for display; the exact rate is on the cash out record.
        usdNgnRate:
          offramp.rail === 'nip' && rate !== null
            ? formatMinorUnits((rate * 100n) / 10n ** BigInt(PRICE_DECIMALS))
            : null,
        rail: offramp.rail,
        accountName: offramp.destination.accountName,
        accountNumber: offramp.destination.accountNumber,
        bankName: offramp.destination.bankName,
        reference: offramp.reference,
        completedAt: offramp.completedAt ?? new Date(),
      }),
    });
  });

/** Call once, with the transfer returned by the settlement that marked it succeeded. */
export const notifyWithdrawalConfirmed = (transfer: TransferRecord): Promise<void> =>
  deliver('withdrawal_confirmed', { transferId: transfer.id }, async () => {
    const to = await recipientEmail(transfer.senderUserId);
    await sendEmail({
      to,
      ...renderWithdrawalConfirmedEmail({
        asset: transfer.asset,
        amount: transfer.amount,
        fee: transfer.fee,
        transferId: transfer.id,
        destination: transfer.destination ?? '',
        ...(transfer.kind === 'onchain'
          ? { paymentHash: transfer.chainTxHash, hashLabel: 'Transaction hash', network: L1_NETWORK_LABEL }
          : { paymentHash: transfer.fiberPaymentHash, network: NETWORK_LABEL }),
        confirmedAt: transfer.updatedAt,
      }),
    });
  });
