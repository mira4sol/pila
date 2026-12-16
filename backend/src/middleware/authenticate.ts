import type { RequestHandler } from 'express';
import { unauthorized } from '../utils/errors.js';
import { verifyAccessToken } from '../utils/jwt.js';

export const authenticate: RequestHandler = (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw unauthorized();
  req.auth = verifyAccessToken(header.slice('Bearer '.length));
  next();
};

export const requireAuth = (req: Express.Request): { userId: string; email: string } => {
  if (!req.auth) throw unauthorized();
  return req.auth;
};
