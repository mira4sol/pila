import type { RequestHandler } from 'express';
import { config } from '../../config/index.js';
import { badRequest, unauthorized } from '../../utils/errors.js';
import { handleAnchorWebhook, verifyAnchorSignature } from './anchor-webhook.service.js';

const parseJson = (raw: Buffer): unknown => {
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch {
    throw badRequest('Malformed JSON body');
  }
};

export const postAnchorWebhook: RequestHandler = async (req, res) => {
  const secret = config.anchor.webhookSecret;
  // Until a secret is configured nothing can be authenticated, so everything is refused.
  if (!secret) throw unauthorized('Anchor webhook is not configured');
  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!verifyAnchorSignature(rawBody, req.get('x-anchor-signature'), secret)) {
    throw unauthorized('Invalid signature');
  }
  const { duplicate, matched } = await handleAnchorWebhook(rawBody, parseJson(rawBody));
  res.status(200).json(duplicate ? { received: true, duplicate: true } : { received: true, matched });
};
