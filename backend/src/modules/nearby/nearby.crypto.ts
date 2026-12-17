import { createPublicKey, verify } from 'node:crypto';
import type { AssetSymbol } from '../../config/assets.js';
import { config } from '../../config/index.js';
import type { EcPublicKeyJwk } from '../../db/schema.js';
import { badRequest } from '../../utils/errors.js';
import { hmacSha256Hex, sha256Hex } from '../../utils/hash.js';

export interface NearbyAuthSigningFields {
  n: string;
  u: string;
  k: string;
  h: string;
  a: AssetSymbol;
  m: string;
  r: string;
  iat: number;
  exp: number;
}

/**
 * Canonical string signed by the payer's offline device (Web Crypto ECDSA P-256 / SHA-256).
 * Must match client/src/lib/nearby/protocol.ts byte-for-byte.
 */
export const buildNearbyAuthPreimage = (p: NearbyAuthSigningFields): string =>
  [
    'pila:nearby:v1',
    p.n,
    p.u,
    p.k,
    p.h.toLowerCase(),
    p.a,
    p.m,
    p.r.toLowerCase(),
    String(p.iat),
    String(p.exp),
  ].join('|');

const decodeBase64Url = (value: string): Buffer => Buffer.from(value, 'base64url');

/** Validates that the JWK is a well-formed P-256 public key and returns its canonical SHA-256 fingerprint. */
export const validateAndFingerprintP256Jwk = (jwk: EcPublicKeyJwk): string => {
  try {
    const keyObject = createPublicKey({ key: jwk, format: 'jwk' });
    if (keyObject.asymmetricKeyType !== 'ec') {
      throw new Error('Expected EC key');
    }
    const details = keyObject.asymmetricKeyDetails;
    if (details?.namedCurve !== 'prime256v1' && details?.namedCurve !== 'P-256') {
      throw new Error('Expected P-256 curve');
    }
  } catch {
    throw badRequest('Invalid ECDSA P-256 public key');
  }
  return sha256Hex(`P-256:${jwk.x}:${jwk.y}`);
};

/**
 * Verifies a 64-byte IEEE P1363 ECDSA P-256 SHA-256 signature produced by Web Crypto (`crypto.subtle.sign`).
 */
export const verifyNearbyAuthSignature = (
  jwk: EcPublicKeyJwk,
  payload: NearbyAuthSigningFields,
  signatureBase64Url: string,
): boolean => {
  try {
    const sig = decodeBase64Url(signatureBase64Url);
    if (sig.length !== 64) return false;
    const publicKey = createPublicKey({ key: jwk, format: 'jwk' });
    const data = Buffer.from(buildNearbyAuthPreimage(payload), 'utf8');
    return verify('sha256', data, { key: publicKey, dsaEncoding: 'ieee-p1363' }, sig);
  } catch {
    return false;
  }
};

export interface NearbyReceiptProofFields {
  txId: string;
  h: string;
  a: AssetSymbol;
  m: string;
  paidAt: number;
}

/** Server-authenticated HMAC proof sent back to the offline payer via the online receiver. */
export const signNearbyReceiptProof = (fields: NearbyReceiptProofFields): string => {
  const preimage = [
    'pila:nearby:rcpt:v1',
    fields.txId,
    fields.h.toLowerCase(),
    fields.a,
    fields.m,
    String(fields.paidAt),
  ].join('|');
  return hmacSha256Hex(config.jwt.secret, preimage).slice(0, 32);
};
