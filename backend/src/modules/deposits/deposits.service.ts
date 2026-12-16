import { randomInt } from 'node:crypto';
import QRCode from 'qrcode';
import type { AssetSymbol } from '../../config/assets.js';
import { config } from '../../config/index.js';
import { db } from '../../db/client.js';
import { newInvoice } from '../../fiber/client.js';
import {
  findInvoiceByShortId,
  findInvoiceForUser,
  insertInvoice,
  listInvoicesForUser,
  markInvoicePaid,
  type InvoiceRecord,
  type NewInvoice,
} from '../../repositories/invoices.repository.js';
import { badRequest, isUniqueViolation, liquidityUnavailable, notFound } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import { toDisplay } from '../../utils/money.js';
import {
  ensureSystemAccounts,
  ensureUserAccounts,
  getAccountId,
  postLedgerTransaction,
} from '../ledger/ledger.service.js';
import { maxReceivable } from '../liquidity/liquidity.service.js';

export type Deposit = InvoiceRecord;

const SHORT_ID_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
/** 10 base62 characters ≈ 59 bits: short enough to share, too many to guess. */
const SHORT_ID_LENGTH = 10;
const SHORT_ID_ATTEMPTS = 3;
export const SHORT_ID_PATTERN = /^[0-9A-Za-z]{10}$/;

const newShortId = (): string =>
  Array.from({ length: SHORT_ID_LENGTH }, () => SHORT_ID_ALPHABET[randomInt(SHORT_ID_ALPHABET.length)]).join(
    '',
  );

/** Inserts the invoice with a fresh short id, drawing a new one in the (astronomically rare) case of a clash. */
const insertWithShortId = async (values: Omit<NewInvoice, 'shortId'>, attempt = 1): Promise<Deposit> => {
  try {
    return await insertInvoice(db, { ...values, shortId: newShortId() });
  } catch (err) {
    if (attempt < SHORT_ID_ATTEMPTS && isUniqueViolation(err, 'invoices_short_id_key')) {
      return insertWithShortId(values, attempt + 1);
    }
    throw err;
  }
};

export interface CreatedDeposit {
  invoice: Deposit;
  qrData: string;
}

/**
 * Refuses an invoice the node could not receive: a payment must fit in one channel's remote side,
 * and without that room the payer's attempt fails in their wallet with nothing reaching us.
 */
const assertReceivable = async (asset: AssetSymbol, amount: bigint): Promise<void> => {
  const scope = config.deposits.inboundCheck;
  if (scope === 'off') return;
  const room = await maxReceivable(asset, scope === 'any');
  if (amount <= room) return;
  logger.warn(
    { asset, amount: toDisplay(amount, asset), canReceive: toDisplay(room, asset) },
    'Deposit refused: not enough receiving room',
  );
  throw liquidityUnavailable(
    room === 0n
      ? `Pila can’t receive ${asset} deposits right now. Please try again later.`
      : `Pila can receive at most ${toDisplay(room, asset)} ${asset} in one deposit right now. Try a smaller amount or try again later.`,
  );
};

export const createDeposit = async (
  userId: string,
  asset: AssetSymbol,
  amount: bigint,
): Promise<CreatedDeposit> => {
  if (amount <= 0n) throw badRequest('Amount must be greater than zero');
  await assertReceivable(asset, amount);

  const created = await newInvoice({
    asset,
    amount,
    description: `Pila ${asset} deposit`,
    expirySeconds: config.fiber.invoiceExpirySeconds,
  });
  const expiresAt =
    created.invoice.expiresAt ??
    new Date(created.invoice.createdAt.getTime() + config.fiber.invoiceExpirySeconds * 1000);

  const invoice = await insertWithShortId({
    userId,
    asset,
    amount,
    invoiceAddress: created.invoiceAddress,
    paymentHash: created.invoice.paymentHash,
    status: 'open',
    expiresAt,
  });
  logger.info({ invoiceId: invoice.id, paymentHash: invoice.paymentHash, asset }, 'Deposit invoice created');

  return { invoice, qrData: await invoiceQrData(created.invoiceAddress) };
};

/** Public lookup behind the shareable payment link. Anyone with the link may pay, so no auth. */
export const getDepositByShortId = async (shortId: string): Promise<Deposit> => {
  const invoice = SHORT_ID_PATTERN.test(shortId) ? await findInvoiceByShortId(db, shortId) : undefined;
  if (!invoice) throw notFound('Payment link not found');
  return invoice;
};

export const invoiceQrData = (invoiceAddress: string): Promise<string> => QRCode.toDataURL(invoiceAddress);

export const listDeposits = async (
  userId: string,
  options: { limit: number; before?: Date },
): Promise<Deposit[]> => listInvoicesForUser(db, userId, options);

export const getDeposit = async (userId: string, id: string): Promise<Deposit> => {
  const invoice = await findInvoiceForUser(db, id, userId);
  if (!invoice) throw notFound('Deposit not found');
  return invoice;
};

/** Credits a Paid invoice exactly once: the conditional status update and the `deposit:<hash>` key both guard it. */
export const creditPaidDeposit = async (invoice: Deposit): Promise<boolean> => {
  const { asset } = invoice;
  return db.transaction(async (tx) => {
    if (!(await markInvoicePaid(tx, invoice.id))) return false;
    await ensureSystemAccounts(tx);
    await ensureUserAccounts(tx, invoice.userId);
    const [floatId, userAccountId] = await Promise.all([
      getAccountId(tx, { type: 'node_float', asset }),
      getAccountId(tx, { type: 'user', asset, userId: invoice.userId }),
    ]);
    await postLedgerTransaction(tx, {
      type: 'deposit',
      asset,
      referenceKey: `deposit:${invoice.paymentHash}`,
      metadata: { invoiceId: invoice.id, paymentHash: invoice.paymentHash },
      entries: [
        { accountId: floatId, direction: 'debit', amount: invoice.amount },
        { accountId: userAccountId, direction: 'credit', amount: invoice.amount },
      ],
    });
    return true;
  });
};
