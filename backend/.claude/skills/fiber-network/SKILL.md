---
name: fiber-network
description: Fiber Network (Nervos CKB) RPC facts for this app — invoices, payments, CKB vs UDT, testnet asset scripts, units, fees, channels and gotchas. Use before touching src/fiber, deposits, transfers or the settlement worker.
---

# Fiber Network

Full notes with sources: `docs/fiber-notes.md`. Node: fnn v0.10.1, testnet, RPC `http://127.0.0.1:8227` (Docker, published on localhost only).

## How the app talks to the node

- Only `src/fiber/client.ts` calls the node. Everything else imports its typed functions.
- JSON-RPC 2.0 POST to `/`, `params: [{...}]` (one object), `[]` for `node_info`.
- Every u64/u128 is a `0x` hex string both ways. Use `toHex`/`fromHex` from `src/utils/money.ts`.
- Unknown param names are silently ignored — a typo fails quietly. Keep param names in one place.
- Startup: `assertNodeReady()` checks `chain_hash` = testnet genesis `0x10639e08…3f9606` and that every UDT in `src/config/assets.ts` is in `node_info.udt_cfg_infos`.

## Assets (testnet)

| Symbol                                                                                                                                                              | Kind   | Decimals | Smallest unit |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | -------- | ------------- |
| CKB                                                                                                                                                                 | native | 8        | shannon       |
| RUSD                                                                                                                                                                | UDT    | 8        | base unit     |
| SUSD                                                                                                                                                                | UDT    | 8        | base unit     |
| cWBTC                                                                                                                                                               | UDT    | 8        | base unit     |
| UDT calls pass `udt_type_script: { code_hash, hash_type, args }`. CKB passes none. A UDT must be in the node's `ckb.udt_whitelist` (config.yml) **and** the peer's. |

## Invoices (deposits)

- `new_invoice { amount, currency: "Fibt", description, expiry, udt_type_script? }` → `{ invoice_address, invoice: { data: { payment_hash } } }`. Always set `expiry` (omitted = never expires).
- `get_invoice { payment_hash }` → `{ status }`: `Open | Received | Paid | Cancelled | Expired`.
- Only `Paid` = funds settled into our channel. `Received` = held, not ours yet.
- There is no `list_invoices`: we persist every payment hash.

## Payments (external transfers)

- `send_payment { invoice }` or keysend `{ target_pubkey, amount, keysend: true, udt_type_script? }`. Add `max_fee_rate` (per thousand) and `timeout`.
- Returns immediately (`Created`); poll `get_payment { payment_hash }`: `Created → Inflight → Success | Failed`.
- Actual fee: `fee`. Failure reason: `failed_error`.
- `parse_invoice { invoice }` before reserving: check currency `Fibt`, amount, asset (udt script attr), expiry.
- `dry_run: true` returns the estimated fee and route without paying.

## Tracking

Poll. No supported subscription API in 0.10.x. The worker polls open invoices and pending payments.

## Liquidity & channels

- Receiving needs **inbound** liquidity (peer's side); sending needs **outbound** (ours).
- Public testnet peers (bottle, bracer — see notes §8) auto-accept CKB channels ≥ 500 CKB. Bootnodes are discovery only.
- Node balance per asset = Σ `local_balance` of `ChannelReady` channels grouped by `funding_udt_type_script`.

## Gotchas

- Never log full invoices or preimages.
- Pubkeys come back without `0x`; hashes with `0x`.
- Faucets: CKB https://faucet.nervos.org, cWBTC https://faucet-cwbtc.ckb.dev, RUSD https://testnet0815.stablepp.xyz/faucet (via JoyID wallet), SUSD https://susd.truthixify.dev (community; paste address).
- SUSD nodes on testnet run fnn 0.11.0-rc2; our 0.10.1 nodes peer with them fine.
