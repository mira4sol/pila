import type { Request } from 'express';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { AppError } from '../utils/errors.js';

const limiter = (windowMs: number, limit: number, keyGenerator?: (req: Request) => string) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    ...(keyGenerator ? { keyGenerator } : {}),
    handler: (_req, _res, next) => {
      next(new AppError(429, 'RATE_LIMITED', 'Too many requests, slow down'));
    },
  });

const userOrIp = (req: Request): string => req.auth?.userId ?? ipKeyGenerator(req.ip ?? '');

export const otpRequestLimit = limiter(15 * 60_000, 5, (req: Request) => {
  const body = req.body as { email?: unknown } | undefined;
  return typeof body?.email === 'string' ? `otp:${body.email.toLowerCase()}` : ipKeyGenerator(req.ip ?? '');
});
export const otpVerifyLimit = limiter(15 * 60_000, 20);
export const moneyMovementLimit = limiter(60_000, 30, userOrIp);
/** Unauthenticated lookups such as payment links: per IP, generous for real use, slow for guessing. */
export const publicLookupLimit = limiter(60_000, 60);
/** Bank name enquiries cost us a provider call and can be used to fish for account holders' names. */
export const nameEnquiryLimit = limiter(60_000, 20, userOrIp);
