import type { RequestHandler } from 'express';
import { getUser } from '../modules/users/users.service.js';
import { AppError, forbidden, unauthorized } from '../utils/errors.js';
import { requireAuth } from './authenticate.js';

export const requireKyc: RequestHandler = async (req, _res, next) => {
  const { userId } = requireAuth(req);
  const user = await getUser(userId);
  if (!user) throw unauthorized();
  if (user.status === 'suspended') throw forbidden('Account suspended');
  if (user.kycStatus !== 'verified')
    throw new AppError(403, 'KYC_REQUIRED', 'Complete identity verification first');
  next();
};
