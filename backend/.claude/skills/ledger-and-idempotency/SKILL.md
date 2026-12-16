---
name: ledger-and-idempotency
description: Double-entry ledger rules, account types, how to post a ledger transaction, and how idempotency works for money-moving endpoints, webhooks and the worker. Use for any code that moves money.
---

# Ledger & idempotency

## Accounts (one per asset)

| Type               | Owner  | Normal side | Meaning                                                       |
| ------------------ | ------ | ----------- | ------------------------------------------------------------- |
| `user`             | user   | credit      | what we owe the user                                          |
| `pending_outbound` | system | credit      | reserved for in-flight external payments                      |
| `fees`             | system | credit      | routing-fee clearing (charged in, paid out in the same DB tx) |
| `node_float`       | system | debit       | funds the node holds for users                                |

Balances are cached on `accounts.balance` (never negative, DB check) and only change inside `postLedgerTransaction`.

## Rules

- Every movement = one `postLedgerTransaction(tx, input)` call with ≥ 2 entries, one asset, Σ debit = Σ credit.
- Never `UPDATE accounts SET balance` anywhere else. Never update/delete entries — reverse with a new transaction.
- Amounts are `bigint` in the asset's smallest unit. Convert at the API edge only (`utils/money.ts`).
- Lock accounts `SELECT … FOR UPDATE` ordered by id (the ledger service does this) to avoid deadlocks.
- Insufficient funds surfaces as `AppError 422 INSUFFICIENT_FUNDS`.

## Flows (A amount, M max fee reserve, F actual fee)

```
deposit                    Dr node_float A           / Cr user A
internal_transfer          Dr sender A               / Cr recipient A
external_transfer_reserve  Dr user A+M               / Cr pending_outbound A+M
external_transfer_settle   Dr pending_outbound A+M   / Cr node_float A, Cr fees F, Cr user M−F
fee                        Dr fees F                 / Cr node_float F
external_transfer_reverse  Dr pending_outbound A+M   / Cr user A+M
```

## Posting

```ts
await db.transaction(async (tx) => {
  await postLedgerTransaction(tx, {
    type: 'deposit',
    asset: 'CKB',
    referenceKey: `deposit:${paymentHash}`,
    entries: [
      { accountId: floatId, direction: 'debit', amount },
      { accountId: userAccountId, direction: 'credit', amount },
    ],
  });
  await markInvoicePaid(tx, invoiceId); // same DB tx
});
```

`referenceKey` is unique. Re-posting the same key returns `{ created: false }` and does nothing — that is what makes worker retries and duplicate poll results safe. Reference keys: `deposit:<payment_hash>`, `transfer:<id>`, `ext:<id>:reserve|settle|fee|reverse`.

## HTTP idempotency

- Money-moving POSTs use `authenticate, idempotent` middleware; `Idempotency-Key` header required (400 if missing).
- Stored per (user, key) with SHA-256 of method + path + stable-JSON body.
  - same key + same body + completed → replay stored status/body
  - same key + different body → 422 `IDEMPOTENCY_KEY_REUSED`
  - same key still running → 409 `IDEMPOTENCY_IN_PROGRESS`
- 5xx responses release the key so the client can retry.

## Webhooks

Insert into `webhook_events (provider, event_id)` first; unique violation = duplicate → ack 200 and stop.
