import type { Request, Response } from 'express';
import { z } from 'zod';
import { isL1Address } from '../../ckb/wallet.js';
import { requireAuth } from '../../middleware/authenticate.js';
import { badRequest } from '../../utils/errors.js';
import { toBaseUnits, toDisplay } from '../../utils/money.js';
import { assetSchema, displayAmountSchema, parse } from '../../utils/validation.js';
import { createOnchainWithdrawal } from '../l1/l1.service.js';
import {
  counterpartyEmails,
  createExternalTransfer,
  createInternalTransfer,
  createTransfer,
  getTransferForUser,
  listTransfers,
  previewInvoice,
  type Transfer,
} from './transfers.service.js';

const internalTransferSchema = z.object({
  asset: assetSchema,
  amount: displayAmountSchema,
  recipient: z.union([z.strictObject({ email: z.email() }), z.strictObject({ userId: z.uuid() })]),
});

const externalTransferSchema = z.object({
  asset: assetSchema,
  amount: displayAmountSchema.optional(),
  destination: z.union([
    z.strictObject({ invoice: z.string().trim().min(1).max(4096) }),
    z.strictObject({
      pubkey: z.string().regex(/^0[23][0-9a-fA-F]{64}$/, 'Pubkey must be 66 hex characters'),
    }),
  ]),
});

const transferSchema = z.object({
  asset: assetSchema,
  /** Required for an email or pubkey; an invoice carries its own amount (if given, it must match). */
  amount: displayAmountSchema.optional(),
  /** A Pila user's email, a Fiber invoice or a Fiber node pubkey. */
  to: z.string().trim().min(1).max(4096),
});

const onchainTransferSchema = z.object({
  asset: assetSchema,
  amount: displayAmountSchema,
  /** CKB testnet address (ckt1…). */
  address: z.string().trim().min(1).max(1024),
});

const idParamsSchema = z.object({ id: z.uuid() });

const invoicePreviewSchema = z.object({ invoice: z.string().trim().min(1).max(4096) });

const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  before: z.iso.datetime({ offset: true }).optional(),
});

export interface TransferResponse {
  id: string;
  kind: Transfer['kind'];
  direction: 'sent' | 'received';
  status: Transfer['status'];
  asset: string;
  amount: string;
  fee: string;
  feeReserve: string;
  senderUserId: string;
  recipientUserId: string | null;
  destination: string | null;
  /** Onchain transfers: hash of the L1 transaction. */
  txHash: string | null;
  /** Internal transfers: the other Pila user's email (recipient when sent, sender when received). */
  counterpartyEmail: string | null;
  paymentHash: string | null;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
}

const toTransferResponse = (
  transfer: Transfer,
  viewerId: string,
  emails: ReadonlyMap<string, string>,
): TransferResponse => ({
  id: transfer.id,
  kind: transfer.kind,
  direction: transfer.senderUserId === viewerId ? 'sent' : 'received',
  status: transfer.status,
  asset: transfer.asset,
  amount: toDisplay(transfer.amount, transfer.asset),
  fee: toDisplay(transfer.fee, transfer.asset),
  feeReserve: toDisplay(transfer.feeReserve, transfer.asset),
  senderUserId: transfer.senderUserId,
  recipientUserId: transfer.recipientUserId,
  destination: transfer.senderUserId === viewerId ? transfer.destination : null,
  txHash: transfer.chainTxHash,
  counterpartyEmail: emails.get(transfer.id) ?? null,
  paymentHash: transfer.fiberPaymentHash,
  failureReason: transfer.failureReason,
  createdAt: transfer.createdAt.toISOString(),
  updatedAt: transfer.updatedAt.toISOString(),
});

const respondWith = async (transfer: Transfer, viewerId: string): Promise<TransferResponse> =>
  toTransferResponse(transfer, viewerId, await counterpartyEmails([transfer], viewerId));

export const postInternalTransfer = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const body = parse(internalTransferSchema, req.body);
  const transfer = await createInternalTransfer(userId, {
    asset: body.asset,
    amount: toBaseUnits(body.amount, body.asset),
    recipient: body.recipient,
  });
  res.status(201).json(await respondWith(transfer, userId));
};

/** 201 when it settled inside Pila; 202 when a Fiber payment is in flight (poll GET /v1/transfers/:id). */
export const postTransfer = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const body = parse(transferSchema, req.body);
  const amount = body.amount === undefined ? undefined : toBaseUnits(body.amount, body.asset);
  const transfer = isL1Address(body.to)
    ? await createOnchainWithdrawal(userId, {
        asset: body.asset,
        amount: requireAmount(amount),
        address: body.to,
      })
    : await createTransfer(userId, { asset: body.asset, amount, to: body.to });
  res.status(transfer.kind === 'internal' ? 201 : 202).json(await respondWith(transfer, userId));
};

const requireAmount = (amount: bigint | undefined): bigint => {
  if (amount === undefined) throw badRequest('Amount is required when sending to a Nervos address');
  return amount;
};

/** 202 with the transfer pending until the L1 transaction confirms; 201 if the address is a Pila user's. */
export const postOnchainTransfer = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const body = parse(onchainTransferSchema, req.body);
  const transfer = await createOnchainWithdrawal(userId, {
    asset: body.asset,
    amount: toBaseUnits(body.amount, body.asset),
    address: body.address,
  });
  res.status(transfer.kind === 'internal' ? 201 : 202).json(await respondWith(transfer, userId));
};

export const postExternalTransfer = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const body = parse(externalTransferSchema, req.body);
  const transfer = await createExternalTransfer(userId, {
    asset: body.asset,
    amount: body.amount === undefined ? undefined : toBaseUnits(body.amount, body.asset),
    destination: body.destination,
  });
  res.status(transfer.kind === 'internal' ? 201 : 202).json(await respondWith(transfer, userId));
};

export const getTransfer = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const { id } = parse(idParamsSchema, req.params);
  res.json(await respondWith(await getTransferForUser(userId, id), userId));
};

export const getTransfers = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const query = parse(listQuerySchema, req.query);
  const transfers = await listTransfers(userId, {
    limit: query.limit,
    before: query.before ? new Date(query.before) : undefined,
  });
  const emails = await counterpartyEmails(transfers, userId);
  res.json({ transfers: transfers.map((transfer) => toTransferResponse(transfer, userId, emails)) });
};

/** What an invoice asks for and whether this user can pay it, before they confirm. */
export const postInvoicePreview = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const { invoice: invoiceAddress } = parse(invoicePreviewSchema, req.body);
  const { invoice, internal, own, maxFee, problem } = await previewInvoice(userId, invoiceAddress);
  const { asset } = invoice;
  const inAsset = (amount: bigint | null): string | null =>
    amount === null || asset === null ? null : toDisplay(amount, asset);
  res.json({
    asset,
    amount: inAsset(invoice.amount),
    maxFee: inAsset(maxFee),
    description: invoice.description,
    payeePubkey: invoice.payeePubkey,
    paymentHash: invoice.paymentHash,
    network: invoice.currency,
    expiresAt: invoice.expiresAt?.toISOString() ?? null,
    internal,
    own,
    payable: problem === null,
    problem,
  });
};
