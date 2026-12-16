import type { RequestHandler } from 'express';
import { z } from 'zod';
import { config } from '../../config/index.js';
import { badRequest, forbidden, unauthorized } from '../../utils/errors.js';
import { parse } from '../../utils/validation.js';
import {
  DOJAH_VERIFICATION_STATUSES,
  handleDojahWebhook,
  isAllowedWebhookIp,
  verifyDojahSignature,
} from './kyc.service.js';

const dojahPayloadSchema = z.looseObject({
  reference_id: z.string().min(1),
  verification_status: z.enum(DOJAH_VERIFICATION_STATUSES),
  status: z.unknown().optional(),
  data: z.record(z.string(), z.unknown()).nullish(),
});

const parseJson = (raw: Buffer): unknown => {
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch {
    throw badRequest('Malformed JSON body');
  }
};

export const postDojahWebhook: RequestHandler = async (req, res) => {
  if (!isAllowedWebhookIp(req.ip, config.dojah.webhookIpAllowlist)) throw forbidden();
  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!verifyDojahSignature(rawBody, req.get('x-dojah-signature'), config.dojah.webhookSecret)) {
    throw unauthorized('Invalid signature');
  }
  const payload = parse(dojahPayloadSchema, parseJson(rawBody));
  const { duplicate } = await handleDojahWebhook(rawBody, payload);
  res.status(200).json(duplicate ? { received: true, duplicate: true } : { received: true });
};
