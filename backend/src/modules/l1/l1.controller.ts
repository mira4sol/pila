import type { Request, Response } from 'express';
import QRCode from 'qrcode';
import { z } from 'zod';
import { config } from '../../config/index.js';
import type { L1DepositRecord } from '../../repositories/l1.repository.js';
import { requireAuth } from '../../middleware/authenticate.js';
import { toBaseUnits, toDisplay } from '../../utils/money.js';
import { assetSchema, displayAmountSchema, parse } from '../../utils/validation.js';
import { getDepositAddress, getL1Deposit, listL1Deposits, previewOnchainWithdrawal } from './l1.service.js';

const idParamsSchema = z.object({ id: z.uuid() });
const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  before: z.iso.datetime({ offset: true }).optional(),
});
const previewSchema = z.object({
  asset: assetSchema,
  amount: displayAmountSchema.optional(),
  address: z.string().trim().min(1).max(1024),
});

const toL1DepositResponse = (deposit: L1DepositRecord): Record<string, unknown> => ({
  id: deposit.id,
  asset: deposit.asset,
  amount: toDisplay(deposit.amount, deposit.asset),
  status: deposit.status,
  txHash: deposit.txHash,
  outputIndex: deposit.outputIndex,
  blockNumber: deposit.blockNumber,
  requiredConfirmations: config.l1.confirmations,
  creditedAt: deposit.creditedAt?.toISOString() ?? null,
  createdAt: deposit.createdAt.toISOString(),
});

/** The user's L1 deposit address, created on first request. Send CKB or a supported token to it. */
export const getL1DepositAddress = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const { address } = await getDepositAddress(userId);
  res.json({
    address,
    network: 'testnet',
    requiredConfirmations: config.l1.confirmations,
    qrData: await QRCode.toDataURL(address),
  });
};

export const getL1Deposits = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const query = parse(listQuerySchema, req.query);
  const deposits = await listL1Deposits(userId, {
    limit: query.limit,
    before: query.before ? new Date(query.before) : undefined,
  });
  res.json({ deposits: deposits.map(toL1DepositResponse) });
};

export const getL1DepositById = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const { id } = parse(idParamsSchema, req.params);
  res.json(toL1DepositResponse(await getL1Deposit(userId, id)));
};

/** Minimum, network fee and any problem with sending to an L1 address, before the user confirms. */
export const postOnchainPreview = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const body = parse(previewSchema, req.body);
  const preview = await previewOnchainWithdrawal(userId, {
    asset: body.asset,
    amount: body.amount === undefined ? undefined : toBaseUnits(body.amount, body.asset),
    address: body.address,
  });
  const inAsset = (amount: bigint | null): string | null =>
    amount === null ? null : toDisplay(amount, body.asset);
  res.json({
    asset: body.asset,
    address: preview.address,
    internal: preview.internal,
    minAmount: inAsset(preview.minAmount),
    fee: inAsset(preview.fee),
    payable: preview.problem === null,
    problem: preview.problem,
  });
};
