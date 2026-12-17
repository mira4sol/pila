import { z } from 'zod';
import { assetSchema, displayAmountSchema } from '../../utils/validation.js';

const base64UrlPattern = /^[A-Za-z0-9_-]+$/;
const hexHashPattern = /^(0x)?[0-9a-fA-F]{64}$/;

export const ecPublicKeyJwkSchema = z.strictObject({
  kty: z.literal('EC'),
  crv: z.literal('P-256'),
  x: z.string().min(40).max(64).regex(base64UrlPattern, 'Invalid JWK x coordinate'),
  y: z.string().min(40).max(64).regex(base64UrlPattern, 'Invalid JWK y coordinate'),
});

export const registerDeviceKeySchema = z.strictObject({
  publicKeyJwk: ecPublicKeyJwkSchema,
  label: z.string().trim().min(1).max(80).default('Pila device'),
});

export const keyIdParamsSchema = z.object({
  id: z.uuid(),
});

export const settleNearbySchema = z.strictObject({
  v: z.literal(1),
  t: z.literal('auth').optional(),
  n: z.uuid(),
  u: z.uuid(),
  k: z.uuid(),
  h: z.string().trim().regex(hexHashPattern, 'Invalid invoice payment hash'),
  a: assetSchema,
  m: displayAmountSchema,
  r: z.email(),
  iat: z.number().int().positive(),
  exp: z.number().int().positive(),
  s: z.string().min(80).max(100).regex(base64UrlPattern, 'Invalid signature encoding'),
});

export type RegisterDeviceKeyInput = z.infer<typeof registerDeviceKeySchema>;
export type SettleNearbyInput = z.infer<typeof settleNearbySchema>;
