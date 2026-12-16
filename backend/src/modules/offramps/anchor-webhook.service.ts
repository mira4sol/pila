import { createHmac, timingSafeEqual } from 'node:crypto';
import { db } from '../../db/client.js';
import {
  findOfframpByAnchorTransferId,
  findOfframpByReference,
  type OfframpRecord,
} from '../../repositories/offramps.repository.js';
import {
  markWebhookEventProcessed,
  recordWebhookEvent,
} from '../../repositories/webhook-events.repository.js';
import { sha256Hex } from '../../utils/hash.js';
import { logger } from '../../utils/logger.js';
import { syncOfframp } from './offramps.service.js';

const PROVIDER = 'anchor';
const TRANSFER_ID = /^\d+-anc_trsf$/;
const OUR_REFERENCE = /^pila[0-9a-f]{32}$/;

const safeEqual = (a: string, b: string): boolean => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

/**
 * x-anchor-signature is Base64(HMAC-SHA1(body, webhook secret)). Anchor's docs and code samples
 * disagree on whether the raw digest or its hex string is Base64-encoded, so both are accepted.
 */
export const verifyAnchorSignature = (
  rawBody: Buffer,
  signature: string | undefined,
  secret: string,
): boolean => {
  if (!signature) return false;
  const hmac = (): ReturnType<typeof createHmac> => createHmac('sha1', secret).update(rawBody);
  const fromDigest = hmac().digest('base64');
  const fromHex = Buffer.from(hmac().digest('hex')).toString('base64');
  const given = signature.trim();
  return safeEqual(given, fromDigest) || safeEqual(given, fromHex);
};

/** Every string in the payload: the event's shape is undocumented, so we look for ids anywhere in it. */
const collectStrings = (value: unknown, out: Set<string> = new Set()): Set<string> => {
  if (typeof value === 'string') out.add(value);
  else if (Array.isArray(value)) for (const item of value) collectStrings(item, out);
  else if (value && typeof value === 'object')
    for (const item of Object.values(value)) collectStrings(item, out);
  return out;
};

const findReferencedOfframps = async (payload: unknown): Promise<OfframpRecord[]> => {
  const found = new Map<string, OfframpRecord>();
  for (const value of collectStrings(payload)) {
    const offramp = TRANSFER_ID.test(value)
      ? await findOfframpByAnchorTransferId(db, value)
      : OUR_REFERENCE.test(value)
        ? await findOfframpByReference(db, value)
        : undefined;
    if (offramp) found.set(offramp.id, offramp);
  }
  return [...found.values()];
};

const eventIdOf = (payload: unknown, rawBody: Buffer): string => {
  if (payload && typeof payload === 'object' && 'data' in payload) {
    const data = payload.data;
    if (data && typeof data === 'object' && 'id' in data && typeof data.id === 'string') return data.id;
  }
  return `sha256:${sha256Hex(rawBody)}`;
};

/**
 * The webhook only says "look again": each referenced offramp is re-read from Anchor's API, never
 * from the payload. If this fails after the event is recorded, the worker still reconciles it.
 */
export const handleAnchorWebhook = async (
  rawBody: Buffer,
  payload: unknown,
): Promise<{ duplicate: boolean; matched: number }> => {
  const eventId = eventIdOf(payload, rawBody);
  if (!(await recordWebhookEvent(db, PROVIDER, eventId))) return { duplicate: true, matched: 0 };
  const offramps = await findReferencedOfframps(payload);
  for (const offramp of offramps) {
    const synced = await syncOfframp(offramp, { force: true });
    logger.info({ eventId, offrampId: offramp.id, status: synced.status }, 'Anchor webhook processed');
  }
  await markWebhookEventProcessed(db, PROVIDER, eventId);
  return { duplicate: false, matched: offramps.length };
};
