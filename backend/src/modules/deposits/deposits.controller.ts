import type { Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/authenticate.js';
import { toBaseUnits, toDisplay } from '../../utils/money.js';
import { assetSchema, displayAmountSchema, parse } from '../../utils/validation.js';
import { createDeposit, getDeposit, listDeposits, type Deposit } from './deposits.service.js';

const createDepositSchema = z.object({ asset: assetSchema, amount: displayAmountSchema });
const idParamsSchema = z.object({ id: z.uuid() });
const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  before: z.iso.datetime({ offset: true }).optional(),
});

export interface DepositResponse {
  id: string;
  asset: string;
  amount: string;
  status: Deposit['status'];
  invoice: string;
  paymentHash: string;
  /** Public id the frontend puts in its payment link (e.g. pila.cash/payment/<shortId>); null on older deposits. */
  shortId: string | null;
  expiresAt: string;
  paidAt: string | null;
  createdAt: string;
}

const toDepositResponse = (invoice: Deposit): DepositResponse => {
  const { asset } = invoice;
  return {
    id: invoice.id,
    asset,
    amount: toDisplay(invoice.amount, asset),
    status: invoice.status,
    invoice: invoice.invoiceAddress,
    paymentHash: invoice.paymentHash,
    shortId: invoice.shortId,
    expiresAt: invoice.expiresAt.toISOString(),
    paidAt: invoice.paidAt?.toISOString() ?? null,
    createdAt: invoice.createdAt.toISOString(),
  };
};

export const postDeposit = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const body = parse(createDepositSchema, req.body);
  const { invoice, qrData } = await createDeposit(userId, body.asset, toBaseUnits(body.amount, body.asset));
  res.status(201).json({ ...toDepositResponse(invoice), qrData });
};

export const getDepositById = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const { id } = parse(idParamsSchema, req.params);
  res.json(toDepositResponse(await getDeposit(userId, id)));
};

export const getDeposits = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const query = parse(listQuerySchema, req.query);
  const deposits = await listDeposits(userId, {
    limit: query.limit,
    before: query.before ? new Date(query.before) : undefined,
  });
  res.json({ deposits: deposits.map(toDepositResponse) });
};
