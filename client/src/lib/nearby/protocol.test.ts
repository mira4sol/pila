import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DEFAULT_BLE_CHUNK_PAYLOAD,
  FrameAssembler,
  LARGE_CHUNK_PAYLOAD,
  buildNearbyAuthPreimage,
  encodeFrames,
  parseNearbyAuth,
  parseNearbyReceipt,
  parseNearbyRequest,
  toBase64Url,
} from './protocol.ts'

void test('FrameAssembler round-trips multi-chunk JSON over 16-byte BLE frames', () => {
  const payload = JSON.stringify({
    v: 1,
    t: 'req',
    h: '0x' + 'ab'.repeat(32),
    a: 'SUSD',
    m: '42.5',
    r: 'merchant@pila.cash',
    i: 'fibt1' + 'q'.repeat(280),
    e: 1800000000,
  })
  const frames = encodeFrames(payload, DEFAULT_BLE_CHUNK_PAYLOAD)
  assert.ok(frames.length > 15)
  for (const frame of frames) {
    assert.ok(frame.length <= 20)
  }

  const assembler = new FrameAssembler()
  let result: string | null = null
  for (const frame of frames) {
    result = assembler.push(frame)
  }
  assert.equal(result, payload)
  const parsed = parseNearbyRequest(result)
  assert.ok(parsed !== null)
  assert.equal(parsed.a, 'SUSD')
  assert.equal(parsed.m, '42.5')
  assert.equal(parsed.r, 'merchant@pila.cash')
})

void test('FrameAssembler round-trips over 180-byte frames and resets on new msgId', () => {
  const first = encodeFrames('{"first":true,"pad":"' + 'x'.repeat(250) + '"}', LARGE_CHUNK_PAYLOAD)
  const secondPayload = JSON.stringify({
    v: 1,
    t: 'rcpt',
    ok: true,
    txId: '11111111-1111-4111-8111-111111111111',
    h: '0x' + 'cd'.repeat(32),
    a: 'CKB',
    m: '10',
    paidAt: 1734440100,
    proof: '0123456789abcdef0123456789abcdef',
  })
  const second = encodeFrames(secondPayload, LARGE_CHUNK_PAYLOAD)

  const assembler = new FrameAssembler()
  // Partial first message gets cleanly superseded by second message
  assert.equal(assembler.push(first[0]), null)
  let out: string | null = null
  for (const f of second) out = assembler.push(f)
  assert.equal(out, secondPayload)
  const receipt = parseNearbyReceipt(out)
  assert.equal(receipt?.ok, true)
})

void test('Web Crypto ECDSA P-256 signature round-trips with canonical preimage', async () => {
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  )
  const fields = {
    n: '22222222-2222-4222-8222-222222222222',
    u: '33333333-3333-4333-8333-333333333333',
    k: '44444444-4444-4444-8444-444444444444',
    h: '0x' + 'ef'.repeat(32),
    a: 'SUSD' as const,
    m: '12.5',
    r: 'receiver@pila.cash',
    iat: 1734440000,
    exp: 1734440300,
  }
  const preimage = buildNearbyAuthPreimage(fields)
  const rawSig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    pair.privateKey,
    new TextEncoder().encode(preimage),
  )
  assert.equal(rawSig.byteLength, 64)

  const authJson = JSON.stringify({
    v: 1,
    t: 'auth',
    ...fields,
    s: toBase64Url(new Uint8Array(rawSig)),
  })
  const parsed = parseNearbyAuth(authJson)
  assert.ok(parsed !== null)
  assert.equal(parsed.a, 'SUSD')

  const valid = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    pair.publicKey,
    rawSig,
    new TextEncoder().encode(preimage),
  )
  assert.equal(valid, true)
})
