import type { Request, Response } from 'express';
import { requireAuth } from '../../middleware/authenticate.js';
import type { UserDeviceKey } from '../../db/schema.js';
import { toDisplay } from '../../utils/money.js';
import { parse } from '../../utils/validation.js';
import {
  keyIdParamsSchema,
  registerDeviceKeySchema,
  settleNearbySchema,
} from './nearby.schemas.js';
import {
  getUserDeviceKeys,
  registerDeviceKey,
  revokeUserDeviceKey,
  settleNearbyAuthorization,
} from './nearby.service.js';

export interface DeviceKeyResponse {
  id: string;
  label: string;
  fingerprint: string;
  lastUsedAt: string | null;
  createdAt: string;
}

const toDeviceKeyResponse = (key: UserDeviceKey): DeviceKeyResponse => ({
  id: key.id,
  label: key.label,
  fingerprint: key.fingerprint,
  lastUsedAt: key.lastUsedAt?.toISOString() ?? null,
  createdAt: key.createdAt.toISOString(),
});

export const postDeviceKey = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const body = parse(registerDeviceKeySchema, req.body);
  const key = await registerDeviceKey(userId, body);
  res.status(201).json(toDeviceKeyResponse(key));
};

export const getDeviceKeys = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const keys = await getUserDeviceKeys(userId);
  res.json({ deviceKeys: keys.map(toDeviceKeyResponse) });
};

export const deleteDeviceKey = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const { id } = parse(keyIdParamsSchema, req.params);
  await revokeUserDeviceKey(userId, id);
  res.status(204).end();
};

export const postSettleNearby = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const body = parse(settleNearbySchema, req.body);
  const { transfer, senderEmail, receipt } = await settleNearbyAuthorization(userId, body);
  res.status(201).json({
    transfer: {
      id: transfer.id,
      kind: transfer.kind,
      direction: 'received' as const,
      status: transfer.status,
      asset: transfer.asset,
      amount: toDisplay(transfer.amount, transfer.asset),
      fee: toDisplay(transfer.fee, transfer.asset),
      feeReserve: toDisplay(transfer.feeReserve, transfer.asset),
      senderUserId: transfer.senderUserId,
      recipientUserId: transfer.recipientUserId,
      destination: null,
      counterpartyEmail: senderEmail,
      paymentHash: transfer.fiberPaymentHash,
      failureReason: transfer.failureReason,
      createdAt: transfer.createdAt.toISOString(),
      updatedAt: transfer.updatedAt.toISOString(),
    },
    receipt,
  });
};
