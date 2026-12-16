import type { RequestHandler } from 'express';
import { z } from 'zod';
import { COUNTRY_CODES, CURRENCY_CODES } from '../../config/markets.js';
import { requireAuth } from '../../middleware/authenticate.js';
import { parse } from '../../utils/validation.js';
import { getProfile, updateProfile } from './users.service.js';

const updateProfileSchema = z.object({
  country: z.enum(COUNTRY_CODES, { error: 'Unsupported country' }),
  defaultCurrency: z.enum(CURRENCY_CODES, { error: 'Unsupported currency' }).optional(),
});

export const getMe: RequestHandler = async (req, res) => {
  const { userId } = requireAuth(req);
  res.json(await getProfile(userId));
};

export const patchMe: RequestHandler = async (req, res) => {
  const { userId } = requireAuth(req);
  const input = parse(updateProfileSchema, req.body);
  res.json(await updateProfile(userId, input));
};
