import type { RequestHandler } from 'express';
import { db } from '../db/client.js';
import {
  completeIdempotencyKey,
  deleteIdempotencyKey,
  findIdempotencyKey,
  insertIdempotencyKeyIfAbsent,
} from '../repositories/idempotency.repository.js';
import { AppError } from '../utils/errors.js';
import { sha256Hex, stableStringify } from '../utils/hash.js';
import { logger } from '../utils/logger.js';
import { requireAuth } from './authenticate.js';

const MAX_KEY_LENGTH = 255;

const readKey = (value: string | undefined): string => {
  if (!value || value.length > MAX_KEY_LENGTH) {
    throw new AppError(
      400,
      'IDEMPOTENCY_KEY_REQUIRED',
      `Idempotency-Key header is required (1-${MAX_KEY_LENGTH} characters)`,
    );
  }
  return value;
};

/** 5xx releases the key so the client can retry; anything else is stored for replay. */
const persistOutcome = async (id: string, status: number, body: unknown): Promise<void> => {
  if (status >= 500) await deleteIdempotencyKey(db, id);
  else await completeIdempotencyKey(db, id, status, body);
};

export const idempotent: RequestHandler = async (req, res, next) => {
  const { userId } = requireAuth(req);
  const key = readKey(req.get('Idempotency-Key'));
  const requestHash = sha256Hex(`${req.method} ${req.baseUrl}${req.path} ${stableStringify(req.body)}`);

  const fresh = await insertIdempotencyKeyIfAbsent(db, { userId, key, requestHash });
  if (!fresh) {
    const existing = await findIdempotencyKey(db, userId, key);
    if (existing && existing.requestHash !== requestHash) {
      throw new AppError(
        422,
        'IDEMPOTENCY_KEY_REUSED',
        'Idempotency-Key was already used with a different request',
      );
    }
    if (existing?.status !== 'completed' || existing.responseStatus === null) {
      throw new AppError(
        409,
        'IDEMPOTENCY_IN_PROGRESS',
        'A request with this Idempotency-Key is still in progress',
      );
    }
    res.set('Idempotency-Replayed', 'true').status(existing.responseStatus).json(existing.responseBody);
    return;
  }

  // Persist when the body is produced (not on socket events, so a disconnect can't leave the key
  // in_progress) and only send once stored, so a client retrying right after a response gets a replay.
  const originalJson = res.json.bind(res);
  res.json = (body: unknown) => {
    const status = res.statusCode;
    persistOutcome(fresh.id, status, body)
      .catch((err: unknown) => {
        logger.error({ err, idempotencyKeyId: fresh.id }, 'Failed to persist idempotency outcome');
      })
      .finally(() => {
        originalJson(body);
      });
    return res;
  };
  next();
};
