---
name: dojah-kyc
description: How the Dojah KYC webhook is verified and processed, which statuses we act on, and how KYC gates money movement. Use when touching src/modules/kyc or require-kyc.
---

# Dojah KYC

## Flow

1. `POST /v1/kyc/session` (auth) → returns `{ widgetId, referenceId }`; the client opens the Dojah widget with that `reference_id`. We store a `kyc_verifications` row (`pending`) and set the user to `pending`.
2. Dojah posts the result to `POST /v1/webhooks/dojah`.

## Webhook verification (before reading the payload)

- Route is mounted with `express.raw()` — the HMAC covers the exact bytes.
- `x-dojah-signature` = hex HMAC-SHA256(raw body, **webhook secret**) — not the API secret key.
- Compare with `crypto.timingSafeEqual` (`safeEqualHex` in utils/hash.ts). Mismatch/missing → 401.
- Optional IP allowlist (`DOJAH_WEBHOOK_IP_ALLOWLIST`, Dojah: 135.119.89.106) → 403 when set and not matched.
- Ignore `x-dojah-signature-v2` (it does not cover the payload).

## Idempotency

No event id is documented, so `event_id = sha256(raw body)` in `webhook_events (provider='dojah')`. Duplicate → 200, no work.

## Statuses

- `verification_status`: `Ongoing | Pending | Completed | Failed | Abandoned`. Only the last three are terminal; others just update the row.
- `Completed` ≠ passed. Mark `verified` only if top-level `status === true` **and** every step in `data.*.status` is a success.
- `Failed`/`Abandoned` (or Completed with a failed step) → `failed`.
- Unknown `reference_id` → 200 and log, no change.

## Gating

`requireKyc` middleware (after `authenticate`) loads the user; `kycStatus !== 'verified'` → 403 `KYC_REQUIRED`. Applied only to bank cash-out (`/v1/offramps` quote and create). Deposits and transfers (internal and Fiber) need no KYC.

## Never

Store or log raw personal data (names, ID numbers, images, file URLs). `result_summary` keeps only statuses and step names.
