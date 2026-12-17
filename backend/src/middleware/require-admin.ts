import type { RequestHandler } from 'express';
import { getUser } from '../modules/users/users.service.js';
import { forbidden, unauthorized } from '../utils/errors.js';
import { requireAuth } from './authenticate.js';

export const requireAdmin: RequestHandler = async (req, _res, next) => {
  const { userId } = requireAuth(req);
  const user = await getUser(userId);
  if (!user) throw unauthorized();
  if (user.status === 'suspended') throw forbidden('Account suspended');
  if (user.role !== 'admin') throw forbidden('Admin access required');
  next();
};
