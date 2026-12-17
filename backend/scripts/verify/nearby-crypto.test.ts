import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import test from 'node:test';
import type { EcPublicKeyJwk } from '../../src/db/schema.js';
import {
  buildNearbyAuthPreimage,
  signNearbyReceiptProof,
  validateAndFingerprintP256Jwk,
  verifyNearbyAuthSignature,
} from '../../src/modules/nearby/nearby.crypto.js';

const makeP256KeyPair = () => {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const raw = publicKey.export({ format: 'jwk' });
  const jwk: EcPublicKeyJwk = {
    kty: 'EC',
    crv: 'P-256',
    x: String(raw.x),
    y: String(raw.y),
  };
  return { jwk, privateKey };
};

void test('validateAndFingerprintP256Jwk accepts valid P-256 JWK and is deterministic', () => {
  const { jwk } = makeP256KeyPair();
  const fp1 = validateAndFingerprintP256Jwk(jwk);
  const fp2 = validateAndFingerprintP256Jwk(jwk);
  assert.equal(fp1.length, 64);
  assert.equal(fp1, fp2);
});

void test('validateAndFingerprintP256Jwk rejects invalid coordinates', () => {
  assert.throws(() =>
    validateAndFingerprintP256Jwk({ kty: 'EC', crv: 'P-256', x: 'not-valid', y: 'not-valid' }),
  );
});

void test('verifyNearbyAuthSignature verifies IEEE P1363 signatures and rejects tampering', () => {
  const { jwk, privateKey } = makeP256KeyPair();
  const payload = {
    n: randomUUID(),
    u: randomUUID(),
    k: randomUUID(),
    h: '0x' + 'ab'.repeat(32),
    a: 'SUSD' as const,
    m: '25.5',
    r: 'Merchant@Example.com',
    iat: 1734440000,
    exp: 1734440300,
  };

  const sig = sign('sha256', Buffer.from(buildNearbyAuthPreimage(payload), 'utf8'), {
    key: privateKey,
    dsaEncoding: 'ieee-p1363',
  }).toString('base64url');

  assert.equal(verifyNearbyAuthSignature(jwk, payload, sig), true);
  // Case-insensitive email & hash normalization in preimage
  assert.equal(
    verifyNearbyAuthSignature(jwk, { ...payload, r: 'merchant@example.com', h: payload.h.toUpperCase() }, sig),
    true,
  );
  // Tampered amount fails
  assert.equal(verifyNearbyAuthSignature(jwk, { ...payload, m: '250.5' }, sig), false);
  // Tampered recipient fails
  assert.equal(verifyNearbyAuthSignature(jwk, { ...payload, r: 'attacker@example.com' }, sig), false);
  // Wrong key fails
  const other = makeP256KeyPair();
  assert.equal(verifyNearbyAuthSignature(other.jwk, payload, sig), false);
});

void test('signNearbyReceiptProof produces deterministic 32-char hex HMAC', () => {
  const fields = {
    txId: randomUUID(),
    h: '0x' + 'cd'.repeat(32),
    a: 'CKB' as const,
    m: '10',
    paidAt: 1734440100,
  };
  const proof1 = signNearbyReceiptProof(fields);
  const proof2 = signNearbyReceiptProof({ ...fields, h: fields.h.toUpperCase() });
  assert.equal(proof1.length, 32);
  assert.equal(proof1, proof2);
});
