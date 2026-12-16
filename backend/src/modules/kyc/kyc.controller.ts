import type { RequestHandler } from 'express';
import { requireAuth } from '../../middleware/authenticate.js';
import { createKycSession, getKycStatus } from './kyc.service.js';

export const postKycSession: RequestHandler = async (req, res) => {
  const { userId } = requireAuth(req);
  res.status(201).json(await createKycSession(userId));
};

export const getStatus: RequestHandler = async (req, res) => {
  const { userId } = requireAuth(req);
  res.json(await getKycStatus(userId));
};
