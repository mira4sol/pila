import type { Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/authenticate.js';
import type { FaucetClaimRecord } from '../../repositories/faucet.repository.js';
import { toDisplay } from '../../utils/money.js';
import { parse } from '../../utils/validation.js';
import {
  claimFaucet,
  FAUCET_ASSETS,
  getFaucetClaim,
  getFaucetStatus,
  listFaucetClaims,
} from './faucet.service.js';

const claimFaucetSchema = z.object({
  asset: z.enum(FAUCET_ASSETS, { error: 'Faucet only supports SUSD and CKB' }),
});

const idParamsSchema = z.object({ id: z.uuid() });

const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  before: z.iso.datetime({ offset: true }).optional(),
});

export interface FaucetClaimResponse {
  id: string;
  asset: string;
  amount: string;
  baseUnits: string;
  ledgerTransactionId: string;
  createdAt: string;
}

const toClaimResponse = (claim: FaucetClaimRecord): FaucetClaimResponse => ({
  id: claim.id,
  asset: claim.asset,
  amount: toDisplay(claim.amount, claim.asset),
  baseUnits: claim.amount.toString(),
  ledgerTransactionId: claim.ledgerTransactionId,
  createdAt: claim.createdAt.toISOString(),
});

export const getFaucet = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const status = await getFaucetStatus(userId);
  res.json({
    network: status.network,
    cooldownSeconds: status.cooldownSeconds,
    assets: status.assets.map((entry) => ({
      asset: entry.asset,
      name: entry.name,
      amount: toDisplay(entry.amount, entry.asset),
      baseUnits: entry.amount.toString(),
      available: entry.available,
      lastClaimedAt: entry.lastClaimedAt?.toISOString() ?? null,
      nextAvailableAt: entry.nextAvailableAt?.toISOString() ?? null,
      remainingSeconds: entry.remainingSeconds,
    })),
  });
};

export const postFaucetClaim = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const body = parse(claimFaucetSchema, req.body);
  const result = await claimFaucet(userId, body.asset);
  res.status(201).json({
    claim: toClaimResponse(result.claim),
    nextAvailableAt: result.nextAvailableAt.toISOString(),
    cooldownSeconds: result.cooldownSeconds,
    balance: {
      asset: result.claim.asset,
      amount: toDisplay(result.balance, result.claim.asset),
      baseUnits: result.balance.toString(),
    },
  });
};

export const getFaucetClaims = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const query = parse(listQuerySchema, req.query);
  const claims = await listFaucetClaims(userId, {
    limit: query.limit,
    before: query.before ? new Date(query.before) : undefined,
  });
  res.json({ claims: claims.map(toClaimResponse) });
};

export const getFaucetClaimById = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const { id } = parse(idParamsSchema, req.params);
  res.json(toClaimResponse(await getFaucetClaim(userId, id)));
};
