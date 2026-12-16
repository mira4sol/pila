import type { RequestHandler } from 'express';
import { config } from '../config/index.js';

const ALLOWED_METHODS = 'GET,POST,PATCH,DELETE,OPTIONS';
const ALLOWED_HEADERS = 'Authorization,Content-Type,Idempotency-Key';
const EXPOSED_HEADERS = 'Idempotency-Replayed';
const PREFLIGHT_MAX_AGE_SECONDS = '600';

/**
 * Lets the web client (a different origin) call the API. Only listed origins get CORS headers;
 * auth is a bearer token, not a cookie, so credentials are never allowed.
 */
export const cors: RequestHandler = (req, res, next) => {
  const origin = req.get('Origin');
  if (!origin || !config.corsOrigins.includes(origin)) {
    next();
    return;
  }
  res.vary('Origin');
  res.set('Access-Control-Allow-Origin', origin);
  res.set('Access-Control-Expose-Headers', EXPOSED_HEADERS);
  if (req.method === 'OPTIONS') {
    res.set('Access-Control-Allow-Methods', ALLOWED_METHODS);
    res.set('Access-Control-Allow-Headers', ALLOWED_HEADERS);
    res.set('Access-Control-Max-Age', PREFLIGHT_MAX_AGE_SECONDS);
    res.status(204).end();
    return;
  }
  next();
};
