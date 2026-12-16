# Fiber Network (fnn v0.10.1, CKB testnet) + Dojah webhooks — integration notes

Researched 2026-12-15. Target: Docker `nervos/fiber:0.10.1`, `chain: testnet`, CKB RPC `https://testnet.ckbapp.dev/`.

Source abbreviations used below:

| Tag              | URL                                                                                                                                                                                                |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **[RPC]**        | https://github.com/nervosnetwork/fiber/blob/v0.10.1/crates/fiber-lib/src/rpc/README.md (tag `v0.10.1`, generated from code; the most authoritative source). `main` has no file at this path (404). |
| **[CFG]**        | https://github.com/nervosnetwork/fiber/blob/v0.10.1/config/testnet/config.yml                                                                                                                      |
| **[SRC:x]**      | Source file `x` at tag v0.10.1, `https://github.com/nervosnetwork/fiber/blob/v0.10.1/<x>`                                                                                                          |
| **[NODES]**      | https://github.com/nervosnetwork/fiber/blob/v0.10.1/docs/network-nodes.md                                                                                                                          |
| **[PUB]**        | https://github.com/nervosnetwork/fiber/blob/v0.10.1/docs/public-nodes.md (its header says "for fnn v0.8.0 and later"; some numbers are pre-0.10, see Gotchas)                                      |
| **[BISCUIT]**    | https://github.com/nervosnetwork/fiber/blob/v0.10.1/docs/biscuit-auth.md                                                                                                                           |
| **[FW-RES]**     | https://www.fiber.world/docs/quick-start/network-resources ("used by the v0.10.1 quick-start guides")                                                                                              |
| **[FW-UDT]**     | https://www.fiber.world/docs/quick-start/transfer-stablecoin                                                                                                                                       |
| **[FW-BASIC]**   | https://www.fiber.world/docs/quick-start/basic-transfer                                                                                                                                            |
| **[FW-FAQ]**     | https://www.fiber.world/docs/faq/troubleshooting                                                                                                                                                   |
| **[DOJAH-WH]**   | https://docs.dojah.io/api-reference/core-concepts/webhooks-signatures                                                                                                                              |
| **[DOJAH-FLOW]** | https://docs.dojah.io/api-reference/hosted-flows-easyonboard/flow-results-webhooks                                                                                                                 |
| **[DOJAH-STAT]** | https://docs.dojah.io/api-reference/core-concepts/verification-statuses                                                                                                                            |
| **[DOJAH-GET]**  | https://docs.dojah.io/api-reference/verifications/get-verification                                                                                                                                 |

---

## 1. JSON-RPC basics

| Item                      | Value                                                                                                                                                                                                                                               | Source                                                                                                                   |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Transport                 | HTTP POST JSON-RPC 2.0 to the root path `/` (e.g. `http://127.0.0.1:8227`). Server is `jsonrpsee`.                                                                                                                                                  | [CFG] `rpc.listening_addr: "127.0.0.1:8227"`; [PUB] curl examples; [SRC:crates/fiber-lib/src/rpc/mod.rs]                 |
| Params                    | **Array with exactly one object**: `"params": [ { ... } ]`. Methods with no params (`node_info`, `list_peers`) use `"params": []`. For methods whose fields are all optional (`list_channels`) send `[{}]`.                                         | [PUB], [FW-BASIC], bruno e2e tests `tests/bruno/e2e/*`                                                                   |
| Integers (u32/u64/u128)   | **`0x`-prefixed hex strings**, e.g. `"0x5f5e100"`. JSON numbers are rejected. The deserializer requires the `0x` prefix (`"uint hex string does not start with 0x"`); output is lowercase without leading zeros.                                    | [SRC:crates/fiber-json-types/src/serde_utils.rs] lines ~100-160; [RPC] field docs ("serialized as a hexadecimal string") |
| `Hash256`                 | 32 bytes, output `0x`-prefixed hex; input accepts with or without `0x`.                                                                                                                                                                             | [RPC] Type `Hash256`                                                                                                     |
| `Pubkey`                  | 33-byte compressed secp256k1, output hex **without** `0x`; input accepts both.                                                                                                                                                                      | [RPC] Type `Pubkey`                                                                                                      |
| `Script`                  | `{ "code_hash": "0x..", "hash_type": "type"                                                                                                                                                                                                         | "data"                                                                                                                   | "data1" | "data2", "args": "0x.." }` (CKB JSON). | [RPC] examples, bruno tests |
| Unknown fields            | Param structs do not use `deny_unknown_fields`; unknown keys are silently ignored (so typos don't error!).                                                                                                                                          | [SRC:crates/fiber-json-types/src/invoice.rs]                                                                             |
| Auth                      | **None by default.** Biscuit (Ed25519) bearer token auth is enabled only if `rpc.biscuit_public_key` is set; then send `Authorization: Bearer <base64 biscuit>`. fnn **refuses to start** if RPC listens on a public address without a biscuit key. | [BISCUIT] §2-3; [SRC:crates/fiber-lib/src/rpc/mod.rs] ~L289                                                              |
| Enabled modules (default) | `cch,channel,graph,payment,info,invoice,peer` (+`watchtower` if built with that feature). `pubsub` and `dev` are **not** enabled by default. Config: `rpc.enabled_modules` / env `RPC_ENABLED_MODULES`.                                             | [SRC:crates/fiber-lib/src/rpc/config.rs]                                                                                 |
| CORS                      | off by default (`rpc.cors_enabled`).                                                                                                                                                                                                                | same                                                                                                                     |

Example request:

```json
{ "jsonrpc": "2.0", "id": 1, "method": "get_invoice", "params": [{ "payment_hash": "0x7d39...cc14" }] }
```

Errors come back as standard JSON-RPC `{"error": {"code": ..., "message": "..."}}`; messages are free-text (e.g. `"invoice already exists"`, `"Currency must be Fibt with the chain network"`) [SRC:crates/fiber-lib/src/rpc/invoice.rs].

**Docker note:** the container's RPC must be reachable from the backend; since a non-private bind requires biscuit, keep RPC on a private Docker network / localhost-published port, never on a public interface.

---

## 2. `node_info`

`params: []`. Returns [RPC] Module Info:

| Field                                                   | Type / encoding                                                                                                   |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `version`                                               | string (expect `"0.10.1"`)                                                                                        |
| `commit_hash`                                           | string                                                                                                            |
| `pubkey`                                                | Pubkey (hex, no 0x) — **this is our node id** for invoices/keysend/`connect_peer`                                 |
| `features`                                              | string[] (e.g. `GOSSIP_QUERIES_REQUIRED`, `BASIC_MPP_REQUIRED`, `TRAMPOLINE_ROUTING_REQUIRED` as seen in [PUB])   |
| `node_name`                                             | string \| null                                                                                                    |
| `addresses`                                             | string[] multiaddrs                                                                                               |
| `chain_hash`                                            | Hash256 — CKB genesis block hash                                                                                  |
| `open_channel_auto_accept_min_ckb_funding_amount`       | u64 hex                                                                                                           |
| `auto_accept_channel_ckb_funding_amount`                | u64 hex                                                                                                           |
| `default_funding_lock_script`                           | Script — the lock that holds the node's on-chain CKB (= funding wallet)                                           |
| `tlc_expiry_delta`                                      | u64 hex (ms)                                                                                                      |
| `tlc_min_value`                                         | u128 hex                                                                                                          |
| `tlc_fee_proportional_millionths`                       | u128 hex                                                                                                          |
| `channel_count`, `pending_channel_count`, `peers_count` | u32 hex                                                                                                           |
| `udt_cfg_infos`                                         | array of `{ name, script: {code_hash, hash_type, args}, auto_accept_amount: u128 hex \| null, cell_deps: [...] }` |

**Testnet check:** `chain_hash` must equal CKB testnet (Pudge/Aggron) genesis hash
`0x10639e0895502b5688a6be8cf69460d76541bfa4821629d86d62ba0aae3f9606`.
Verified live: `get_block_hash("0x0")` on `https://testnet.ckbapp.dev/` returned this value (2026-12-15), and the testnet public node's `node_info` in [PUB] (UDT payment section) shows the same `chain_hash`.
Mainnet genesis (for a guard): `0x92b197aa1fba0f63633922c61c92375c9c074a93e85963554f5499fe1450d0e5` (live `get_block_hash("0x0")` on `https://mainnet.ckbapp.dev/`).
Also assert `version` starts with `0.10.` and `udt_cfg_infos` contains the RUSD script below.

---

## 3. Invoices (Module `Invoice`, [RPC])

### `new_invoice` params

| Param                      | Type                                 | Notes                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `amount`                   | u128 hex, **required**               | shannons for CKB; UDT base units when `udt_type_script` set                                                                                                                                                                                                                                                                                                                                                      |
| `currency`                 | `Currency`, **required**             | `"Fibb"` mainnet, **`"Fibt"` testnet**, `"Fibd"` devnet. Must match node chain, else error `Currency must be ... with the chain network` [SRC:rpc/invoice.rs].                                                                                                                                                                                                                                                   |
| `description`              | string, opt                          |                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `payment_preimage`         | Hash256, opt                         | If set, `payment_hash` must be absent. **If both absent, the node generates a random preimage** (so preimage is optional).                                                                                                                                                                                                                                                                                       |
| `payment_hash`             | Hash256, opt                         | If set (and no preimage) → **hold invoice**: TLC is held until you call `settle_invoice`.                                                                                                                                                                                                                                                                                                                        |
| `expiry`                   | u64 hex, opt, **seconds**            | **No default: if omitted the invoice never expires** (`is_expired()` only checks when `expiry_time` attr exists) [SRC:crates/fiber-types/src/invoice.rs ~L853]. Always set it.                                                                                                                                                                                                                                   |
| `fallback_address`         | string, opt                          |                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `final_expiry_delta`       | u64 hex, opt, **milliseconds**       | Code: default & min = `MIN_TLC_EXPIRY_DELTA` = 2/3 epoch = 9,600,000 ms (160 min) on non-test builds; max = 14 days (`MAX_PAYMENT_TLC_EXPIRY_LIMIT`) [SRC:crates/fiber-lib/src/fiber/config.rs, rpc/invoice.rs]. README text says "Minimal value is 16 hours" — conflicts with code; the [PUB] testnet example shows default attr `final_htlc_minimum_expiry_delta: "0x927c00"` (=9,600,000). Simplest: omit it. |
| `udt_type_script`          | Script, opt                          | set for RUSD invoices                                                                                                                                                                                                                                                                                                                                                                                            |
| `hash_algorithm`           | `"ckb_hash"` (default) \| `"sha256"` |                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `allow_mpp`                | bool, opt                            | requires node MPP feature                                                                                                                                                                                                                                                                                                                                                                                        |
| `allow_trampoline_routing` | bool, opt                            |                                                                                                                                                                                                                                                                                                                                                                                                                  |

### Return shape (`new_invoice`) and `payment_hash` location

```json
{
  "invoice_address": "fibt1000000001p...", // encoded invoice string to give the payer
  "invoice": {
    "currency": "Fibt",
    "amount": "0x5f5e100",
    "signature": "0412...",
    "data": {
      "timestamp": "0x19d7301e572", // u128 hex, ms since epoch
      "payment_hash": "0x7d39...cc14", // <-- invoice.data.payment_hash
      "attrs": [
        { "description": "..." },
        { "expiry_time": "0xe10" },
        { "final_htlc_minimum_expiry_delta": "0x927c00" },
        { "hash_algorithm": "sha256" },
        { "payee_public_key": "02e9..." },
        { "udt_script": "0x..." }
      ] // udt_script = molecule-encoded Script hex
    }
  }
}
```

Source: [PUB] multi-hop example response; bruno `tests/bruno/e2e/invoice-ops/1-gen-invoice.bru` reads `result.invoice.data.payment_hash`. `attrs` is an array of single-key objects ([RPC] Type `Attribute`).

The response does **not** return the preimage. If you need it (e.g. to prove payment), generate it yourself (32 random bytes) and pass `payment_preimage`.

### Other invoice methods

| Method           | Params                                    | Returns                                                                                                                                                            |
| ---------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `get_invoice`    | `{ payment_hash }`                        | `{ invoice_address, invoice, status }`                                                                                                                             |
| `parse_invoice`  | `{ invoice: "<invoice_address string>" }` | `{ invoice }` (no status; works offline)                                                                                                                           |
| `cancel_invoice` | `{ payment_hash }`                        | `{ invoice_address, invoice, status }`. Allowed for `Open`; errors if `Paid` / already `Cancelled` / `Received` with preimage known [SRC:fiber/network.rs ~L4925]. |
| `settle_invoice` | `{ payment_hash, payment_preimage }`      | `null`; for hold invoices only                                                                                                                                     |

There is **no `list_invoices`** in v0.10.1 — persist every `payment_hash` yourself.

### `CkbInvoiceStatus` ([RPC] + source)

| Status      | Meaning                                                                                                                                                                | Funds ours?                         |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `Open`      | can be paid                                                                                                                                                            | no                                  |
| `Received`  | TLC(s) accepted but **not settled** (hold invoice waiting for `settle_invoice`, or MPP parts still collecting)                                                         | **no**                              |
| `Paid`      | set when our node fulfilled (removed with preimage) the received TLC [SRC:crates/fiber-lib/src/fiber/channel.rs ~L2417] → amount is now in our channel `local_balance` | **yes — the only "settled" status** |
| `Cancelled` | cancelled via RPC                                                                                                                                                      | no                                  |
| `Expired`   | computed on read: `get_invoice`/`cancel_invoice` report `Expired` when status is `Open` and `timestamp+expiry` passed [SRC:rpc/invoice.rs ~L314]                       | no                                  |

"Paid" = settled off-chain into the channel; it is not an on-chain settlement. Funds reach L1 only when the channel closes.

---

## 4. Payments (Module `Payment`, [RPC])

### `send_payment` params (all optional individually, but you need `invoice` or `target_pubkey`+`amount`+(`payment_hash` or `keysend`))

| Param                                        | Type                    | Notes                                                                                                                                                       |
| -------------------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `target_pubkey`                              | Pubkey                  | payee node                                                                                                                                                  |
| `amount`                                     | u128 hex                | shannons for CKB; UDT base units for UDT. Defaults to invoice amount.                                                                                       |
| `payment_hash`                               | Hash256                 | random if `keysend: true`; taken from invoice if present                                                                                                    |
| `invoice`                                    | string                  | encoded invoice (`fibt1...`)                                                                                                                                |
| `keysend`                                    | bool                    | **Keysend to a pubkey is supported** (bruno `udt-router-pay/15-node1-send-payment-keysend.bru`: `target_pubkey`+`amount`+`keysend:true`+`udt_type_script`). |
| `udt_type_script`                            | Script                  | required for UDT keysend; for invoice payments the invoice carries it                                                                                       |
| `max_fee_amount`                             | u128 hex                | "in shannons" per README (see Open questions for UDT)                                                                                                       |
| `max_fee_rate`                               | u64 hex                 | **per thousand**, default 5 (=0.5%)                                                                                                                         |
| `timeout`                                    | u64 hex, seconds        | payment cancelled if not completed                                                                                                                          |
| `final_tlc_expiry_delta`, `tlc_expiry_limit` | u64 hex, ms             |                                                                                                                                                             |
| `max_parts`                                  | u64 hex                 | MPP                                                                                                                                                         |
| `trampoline_hops`                            | Pubkey[]                |                                                                                                                                                             |
| `allow_self_payment`                         | bool, default false     | circular rebalancing                                                                                                                                        |
| `custom_records`                             | `{ "0x1": "0x0102.." }` | keys u32 hex (0..65535), total value size ≤ 2048 bytes                                                                                                      |
| `hop_hints`                                  | HopHint[]               |                                                                                                                                                             |
| `dry_run`                                    | bool, default false     | builds route + fee, does not send                                                                                                                           |

### Return (same shape for `send_payment`, `get_payment`, `list_payments` items) — `GetPaymentCommandResult`

```json
{ "payment_hash": "0x...", "payment_preimage": "0x..." | null,
  "status": "Created" | "Inflight" | "Success" | "Failed",
  "created_at": "0x19d730291e3", "last_updated_at": "0x19d730291e3",   // ms since epoch, hex
  "failed_error": null | "string",        // failure reason
  "fee": "0x30da4",                        // fee paid (u128 hex)
  "custom_records": null,
  "routers": [ { "nodes": [ { "pubkey": "..", "amount": "0x..", "channel_outpoint": "0x.." } ] } ] }
```

- `send_payment` is **asynchronous**: it returns immediately with `status: "Created"` ([PUB] example). Poll `get_payment { payment_hash }`.
- Status flow `Created -> Inflight -> Success | Failed` ([RPC] Type `PaymentStatus`). `Success` = "A payment TLC was successfully claimed. Other attempts may still be pending" (MPP). `Failed` = session terminated. Terminal: `Success`, `Failed`.
- Actual fee: `fee`. Failure reason: `failed_error` (decoded error code text, e.g. `TemporaryChannelFailure`, `FeeInsufficient`, `IncorrectOrUnknownPaymentDetails` — [FW-FAQ] "Payment Error Codes Reference").
- Proof of payment: `payment_preimage` populated on success.
- **dry_run fee estimate**: `send_payment {..., "dry_run": true}` returns the same shape with `fee` = estimated fee and `routers`; nothing is sent ([RPC], [FW-FAQ] "Fee Too High"). Route failure → JSON-RPC error (e.g. "Failed to build route").
- `list_payments { status?, limit? (default 15), after? }` → `{ payments: [...], last_cursor }`.
- `build_router` / `send_payment_with_router` exist for manual routes.

Sender pays `amount + fee`; receiver gets `amount` ([PUB]: 3×1 CKB paid, sender debited 300,600,300 shannons, receiver credited 300,000,000).

---

## 5. Polling vs subscriptions

- v0.10.1 has a WebSocket subscription `subscribe_store_changes` / notification `store_changes` / `unsubscribe_store_changes`, **only when `pubsub` is added to `rpc.enabled_modules`** (not default). It is undocumented in [RPC]; its comment says it exists so a separately running CCH service can receive store changes. Payload is the internal `StoreChange` enum (`PutPreimage`, `PutCkbInvoiceStatus{payment_hash, invoice_status}`, `PutPaymentSession`, `PutAttempt`) serialized with internal serde — not a stable API. Sources: [SRC:crates/fiber-lib/src/rpc/pubsub.rs], [SRC:crates/fiber-lib/src/store/store_impl/mod.rs ~L567], [SRC:rpc/mod.rs ~L401].
- **Recommendation: poll.** `get_invoice` for each open invoice (until `Paid`/`Cancelled`/`Expired`) and `get_payment` for each outbound payment (until `Success`/`Failed`), every 1-3 s while active with backoff; plus a periodic reconciliation sweep. The official quick start also says "Poll the returned payment_hash until status is Success or Failed" ([FW-BASIC]).

---

## 6. CKB vs UDT units

- 1 CKB = 10^8 shannons (`CKB_SHANNONS = 100_000_000`) [SRC:crates/fiber-lib/src/fiber/config.rs L23]. CKB amounts everywhere are shannons.
- UDT amounts are **raw base units**; Fiber applies no decimals ([FW-UDT] "Why funding-amount 10 also runs").
- UDT is selected by passing the full type Script: `udt_type_script` (invoice, send_payment), `funding_udt_type_script` (open_channel). Omit/null = CKB. The UDT must be in the node's `ckb.udt_whitelist` (and the peer's).
- **RUSD (our node's only whitelisted UDT)**
  ```json
  {
    "code_hash": "0x1142755a044bf2ee358cba9f2da187ce928c91cd4dc8692ded0337efa677d21a",
    "hash_type": "type",
    "args": "0x878fcc6f1f08d48e87bb1c3b3d5083f23f8a39c5d5c764f253b55b998526439b"
  }
  ```
  Same script + cell dep (type_id args `0x97d30b72...8b0f`) as the official [CFG].
- **RUSD decimals = 8** per Fiber's official docs: [NODES] Testnet table "`2000000000` (≥ 20 RUSD auto-accepted)"; [PUB] "Testnet: UDT (RUSD) Payment": `0x77359400` = 20 RUSD, `0x5f5e100` (100,000,000) = 1 RUSD. Not confirmed from a Stable++ source (see Open questions). Our `auto_accept_amount: 1000000000` = 10 RUSD.
- **Wrapped BTC on testnet:** yes, **cWBTC** exists: type script `code_hash 0x25c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb`, `hash_type type`, `args 0x9a1086531ed6dc69e0bd44cef5278e03faf3015b31aff60b08fb87663ce8507100000000`, cell_dep tx `0xbf6fb538763efec2a70a6a3dcb7242787087e1030c4e7d86585bc63a9d337f5f` index 0 `dep_type code`, **8 decimals**, faucet `https://faucet-cwbtc.ckb.dev` (100 cWBTC/request) ([FW-UDT] §config; [FW-RES] Faucets). It is **not** in the official [CFG] whitelist and **not whitelisted on our node** → cWBTC cannot be used without a config change + restart. (Note: [FW-UDT] writes `args` as a regex `^0x...$` in the whitelist.) USDI is the mainnet stablecoin in [NODES]; no testnet USDI is documented.

---

## 7. Channels & peers ([RPC] Modules Channel/Peer)

### `connect_peer`

`{ address?: "<multiaddr>", pubkey?: "<pubkey>", save?: bool, addr_type?: "tcp"|"ws"|"wss" }` — one of address/pubkey required; pubkey resolution needs synced gossip, so pass both on first connect ([FW-RES]). Returns `null`. `list_peers` → `{ peers: [{ pubkey, address }] }`. `disconnect_peer { pubkey }`.

### `open_channel`

| Param                                                                                                                                                                                                                      | Notes                                                                         |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `pubkey`                                                                                                                                                                                                                   | peer pubkey (was `peer_id` before v0.8.0)                                     |
| `funding_amount`                                                                                                                                                                                                           | u128 hex — CKB shannons, or UDT base units when `funding_udt_type_script` set |
| `public`                                                                                                                                                                                                                   | bool, opt (default true per external-funding doc)                             |
| `one_way`                                                                                                                                                                                                                  | bool, opt                                                                     |
| `funding_udt_type_script`                                                                                                                                                                                                  | Script, opt                                                                   |
| `shutdown_script`, `commitment_delay_epoch`, `commitment_fee_rate`, `funding_fee_rate`, `tlc_expiry_delta` (ms), `tlc_min_value`, `tlc_fee_proportional_millionths`, `max_tlc_value_in_flight`, `max_tlc_number_in_flight` | optional                                                                      |

Returns `{ temporary_channel_id }`. Peer must be connected first. 0.10.x cannot open new channels with pre-0.10 peers ([FW-FAQ] "Cannot Open Channel").

### `list_channels`

Params `{ pubkey?, include_closed? (false), only_pending? }`. Returns `{ channels: Channel[] }`:

```json
{
  "channel_id": "0x8cfd...",
  "is_public": true,
  "is_acceptor": false,
  "is_one_way": false,
  "channel_outpoint": "0x31b2...00000000",
  "pubkey": "02b6...",
  "funding_udt_type_script": null, // or the RUSD Script
  "state": { "state_name": "ChannelReady" }, // also may carry "state_flags"
  "local_balance": "0x9502f9000",
  "offered_tlc_balance": "0x0",
  "remote_balance": "0x38407b700",
  "received_tlc_balance": "0x0",
  "pending_tlcs": [],
  "latest_commitment_transaction_hash": "0x...",
  "created_at": "0x19d72fe29f6",
  "enabled": true,
  "tlc_expiry_delta": "0xdbba00",
  "tlc_fee_proportional_millionths": "0x3e8",
  "shutdown_transaction_hash": null,
  "failure_detail": null
}
```

([PUB] testnet example). `state_name` values: `NegotiatingFunding`, `CollaboratingFundingTx`, `SigningCommitment`, `AwaitingTxSignatures`, `AwaitingChannelReady`, `ChannelReady`, `ShuttingDown`, `Closed`, `Stale` ([RPC] Type `ChannelState`).

**Node-held balance per asset (reconciliation):**

```
asset_key = funding_udt_type_script == null ? "CKB" : `${code_hash}|${hash_type}|${args}`
spendable[asset] = Σ local_balance          over channels with state.state_name == "ChannelReady"
inflight_out[asset] = Σ offered_tlc_balance  (outgoing TLCs not yet settled)
inflight_in[asset]  = Σ received_tlc_balance (incoming TLCs not yet settled)
```

`local_balance` **excludes** the per-side CKB reserve ([PUB]: 499 CKB funded → `local_balance` 400 CKB under the old 99 CKB reserve). For CKB, on-chain balance of `default_funding_lock_script` is separate (query CKB indexer `get_cells_capacity`). Whether `local_balance` already excludes `offered_tlc_balance` is not documented — see Open questions.

Other: `shutdown_channel { channel_id, close_script?, fee_rate?, force? }`, `update_channel`, `abandon_channel`, `accept_channel { temporary_channel_id, funding_amount, ... }` (manual accept when below auto-accept threshold).

### Minimum funding / reserves (v0.10.x)

| Item                                                      | Value                                                                                                                       | Source                                                                                                                  |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Per-side reserve, CKB channel (V2)                        | **100 CKB** (99 CKB commitment cell + 1 CKB shutdown fee); not spendable off-chain                                          | [FW-RES] "Channel Capacity"; [SRC:fiber/config.rs] `MIN_OCCUPIED_CAPACITY = 99 CKB`, `DEFAULT_MIN_SHUTDOWN_FEE = 1 CKB` |
| Per-side CKB reserve, UDT channel                         | separate CKB reserve, e.g. **185 CKB** for cWBTC (36-byte args); RUSD has 32-byte args so likely slightly less — unverified | [FW-UDT] "CKB Requirement"                                                                                              |
| Default `open_channel_auto_accept_min_ckb_funding_amount` | 100 CKB                                                                                                                     | [SRC:fiber/config.rs]                                                                                                   |
| Default `auto_accept_channel_ckb_funding_amount`          | 100 CKB (99+1)                                                                                                              | same                                                                                                                    |
| Public testnet nodes (bottle/bracer) accept               | **≥ 500 CKB** auto-accepted (499 CKB stays pending) — gives 400 CKB spendable; they contribute 250 CKB                      | [FW-RES] Testnet table & note                                                                                           |
| Extra on-chain CKB needed                                 | + 61 CKB change cell + tx fee (≈ 562+ CKB total for a 500 CKB channel)                                                      | [PUB] "Fund the accounts"                                                                                               |

---

## 8. Testnet funds & peers

- **CKB faucet:** https://faucet.nervos.org ([FW-RES], [PUB]). Paste the node's `ckt1...` address.
- **RUSD faucet:** https://testnet0815.stablepp.xyz/faucet — "cannot directly fill an address": claim via a wallet such as JoyID (https://testnet.joyid.dev/) and transfer to the node address ([PUB] "Fund the accounts").
- **cWBTC faucet:** https://faucet-cwbtc.ckb.dev (not usable by our node unless whitelisted).
- **Node funding address:** `node_info.default_funding_lock_script` (secp256k1-blake160 lock, `code_hash 0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8`, `hash_type type`, `args` = lock arg). Encode as a testnet full address (prefix `ckt`) with a CKB SDK (e.g. `@ckb-ccc/core` `Address.fromScript(script, client)`). The key is `<data-dir>/ckb/key` (64-hex privkey, no 0x, encrypted with `FIBER_SECRET_KEY_PASSWORD` at start); `ckb-cli util key-info --privkey-path <key>` prints the address ([PUB] step 2/5, [FW-UDT]). [FW-BASIC] says the full `close_script` is `fnn-cli info` → `default_funding_lock_script`.
- **Explorer:** https://explorer.nervos.org/aggron ; nodes dashboard https://dashboard.fiber.channel/nodes ([FW-RES]).
- **Bootnodes in config** (`54.179.226.154` `Qmes1EBD...`, `16.163.7.105` `QmdyQWjP...`): "**Bootnodes are used for peer discovery only and cannot be used to create payment channels**" ([NODES], top note). Do not open channels to them.
- **Public testnet nodes that accept channels** ([FW-RES], [NODES]):

| Name                        | Pubkey                                                               | TCP address                                                                              |
| --------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| fiber-testnet-public-bottle | `02b6d4e3ab86a2ca2fad6fae0ecb2e1e559e0b911939872a90abdda6d20302be71` | `/dns4/bottle.fiber.channel/tcp/8119/p2p/QmXen3eUHhywmutEzydCsW4hXBoeVmdET2FJvMX69XJ1Eo` |
| fiber-testnet-public-bracer | `0291a6576bd5a94bd74b27080a48340875338fff9f6d6361fe6b8db8d0d1912fcc` | `/dns4/bracer.fiber.channel/tcp/8119/p2p/QmbKyzq9qUmymW2Gi8Zq7kKVpPiNA1XUJ6uMvsUC4F3p89` |

CKB auto-accept: ≥ 500 CKB (contribute 250 CKB inbound). UDT auto-accept: [NODES] (v0.10.1 tag) says **RUSD ≥ 20 RUSD** (`2000000000`); [FW-RES]/[FW-UDT] (checked 2026-12-07) say "500 CKB or **10 cWBTC**". Conflicting → check live `graph_nodes` `udt_cfg_infos` for these pubkeys before opening an RUSD channel.

Inbound liquidity: a channel we open has remote_balance = peer's contribution (250 CKB − 100 reserve = 150 CKB) → we can only _receive_ up to that over that channel.

---

## 9. Dojah webhooks ([DOJAH-WH], [DOJAH-FLOW], [DOJAH-STAT], [DOJAH-GET])

**Subscribe:** `POST https://api.dojah.io/api/v1/webhook/subscribe`, headers `Authorization: <secret_key>` (raw, not Bearer), `AppId: <app_id>`, body `{ "webhook": "https://.../dojah/webhook", "service": "kyc_widget" }`. Respond `200` to ack.

**Verification — every delivery carries both headers:**

| Header                 | Algorithm                        | Key                                                                                                                                  | Input                               |
| ---------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------- |
| `x-dojah-signature`    | **HMAC-SHA256**, hex digest      | **webhook secret** of the subscription (dashboard Developers → Webhooks → "Secret" column). Docs: "This is not your API secret key." | raw request body bytes              |
| `x-dojah-signature-v2` | plain **SHA256** (not HMAC), hex | the code sample uses env `DOJAH_SECRET_KEY` ("your secret key")                                                                      | the key alone — payload not covered |

- The user's belief (**HMAC-SHA256 with the webhook secret**) **matches** the current docs for `x-dojah-signature`. Not SHA512. Discrepancy to note: v2 is not HMAC and does not authenticate the payload; it is effectively a static shared token → use `x-dojah-signature` (body HMAC). Compare in constant time over the **raw body** (re-serialising JSON breaks the HMAC), reject with 401.
- **IP allowlist:** `135.119.89.106` ([DOJAH-WH] "IP allowlisting").

**`kyc_widget` (EasyOnboard) payload — top-level fields** (no `entity` wrapper):
`reference_id` (e.g. `"DJ-92F24FA662"`, the value you passed at launch, min 10 chars), `widget_id`, `verification_status`, `status` (boolean overall), `message`, `id_type`, `value`, `verification_type`, `verification_mode`, `verification_value`, `verification_url`, `id_url`, `back_url`, `selfie_url`, `signature` (signed PDF URL), `verification_pdf`, `aml: { status: bool }`, `data: {...}`, `metadata: { ipinfo: {...}, device_info }`.

**Step-level results:** `data.<step>` for steps such as `index`, `user_data`, `countries`, `government_data`, `phone_number`, `id`, `selfie`, `address`, `business_data`, `business_id`, `additional_document` — each typically `{ "status": true|false, "message": "...", "data": {...} }` (some, e.g. `business_data`, `additional_document`, have no status wrapper in the sample).

**`verification_status` values:** `Ongoing`, `Pending`, `Completed`, `Failed`, `Abandoned`. **Terminal: `Completed`, `Failed`, `Abandoned`**; `Ongoing`/`Pending` mean more events will come. **`Completed` ≠ passed** — also require top-level `status === true` and the required steps' `status === true` (sample: `Completed` while `address.status` and `aml.status` are false).

**Event id:** **none documented.** No event id / delivery id / timestamp header. Idempotency must be keyed on `reference_id` + `verification_status` (+ hash of body). Retry policy is not documented.

Authoritative re-fetch: `GET https://api.dojah.io/api/v1/kyc/verification?reference_id=...` with `Authorization` + `AppId` ([DOJAH-GET]). File URLs expire after ~1 hour — copy immediately.

---

## 10. Gotchas

1. **Hex everywhere**: all integers are `"0x..."` strings, JSON numbers fail; use `BigInt` (u128 overflows JS number). Pubkeys come back _without_ `0x`, hashes _with_ `0x` — normalise before comparing/storing.
2. `params` is `[ {..} ]`; unknown/misspelled fields are silently ignored (e.g. [PUB] still sends obsolete `final_cltv`). Validate your own request shapes.
3. `new_invoice` without `expiry` → **never expires**. `expiry` is seconds; `final_expiry_delta`/TLC fields are **milliseconds**; timestamps are ms since epoch.
4. `Received` ≠ paid. Only credit on `Paid`.
5. `Expired` is computed on read; there's no `list_invoices` — keep your own index of payment hashes and poll.
6. `send_payment` returns `Created` immediately; failures may appear only via `get_payment`. Route-building errors come back as RPC errors synchronously. Right after `ChannelReady` you may get "Failed to build route" — wait and retry ([PUB]).
7. Duplicate `payment_hash`/preimage → `"invoice already exists"`.
8. Currency must be `Fibt` on testnet; invoice strings start with `fibt`.
9. Reserves: 100 CKB per side (V2), UDT channels need extra CKB (≈185 CKB for cWBTC). [PUB] still says 99 CKB / 499 CKB (pre-0.10) — **use ≥ 500 CKB** with public nodes ([FW-RES]: 499 stays pending).
10. A UDT must be whitelisted on **both** nodes; our node only has RUSD. Changing the whitelist requires a config edit + restart.
11. Bootnodes ≠ channel peers.
12. Receiving requires inbound liquidity (peer's side of the channel). Opening a channel only gives us outbound liquidity plus whatever the peer auto-contributes.
13. RPC has no auth by default — never expose port 8227 publicly; fnn refuses to bind publicly without biscuit.
14. Back up the data dir (`ckb/key`, store); [CFG] comments recommend `store_sync_writes: true` for a node that holds others' funds.
15. Dojah: HMAC the **raw** body; `Completed` is not "approved"; file links expire in ~1h; no event id.

---

## Open questions / decisions

| #   | Question                                                                                                                                                       | Simplest safe choice                                                                                                                                                                                   |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | RUSD decimals: only Fiber docs ([NODES], [PUB]) imply 8; no Stable++ doc found stating it (search of stablepp.gitbook.io found nothing).                       | Use **8** and verify once on the explorer / RUSD info cell before going live; store amounts as base-unit BigInt strings so decimals only affect display.                                               |
| 2   | Do public testnet nodes currently auto-accept **RUSD** channels? [NODES] (v0.10.1) says yes (≥20 RUSD); fiber.world (2026-12-07) lists only cWBTC (≥10 cWBTC). | Call `graph_nodes` and read `udt_cfg_infos` for bottle/bracer before opening; if RUSD absent, start with CKB-only channels.                                                                            |
| 3   | `max_fee_amount` unit for UDT payments — README says "in shannons" generically.                                                                                | Assume it is in the payment asset's base units; prefer `max_fee_rate` (per-thousand) for UDT, and confirm with a `dry_run`.                                                                            |
| 4   | Does `local_balance` already exclude in-flight `offered_tlc_balance`? Not documented.                                                                          | Report `local_balance` as spendable and `offered_tlc_balance`/`received_tlc_balance` separately; never sum them into "settled".                                                                        |
| 5   | `final_expiry_delta` minimum: README says 16 h, code says 160 min (9,600,000 ms).                                                                              | Omit the param (node default).                                                                                                                                                                         |
| 6   | `pubsub` subscription is undocumented/internal; may not be wired in the Docker image's mode.                                                                   | Don't use; poll.                                                                                                                                                                                       |
| 7   | Dojah `x-dojah-signature-v2` key: text says "your secret key" — ambiguous between API secret and webhook secret.                                               | Ignore v2; verify `x-dojah-signature` (HMAC-SHA256 of raw body with the webhook secret) + optional IP allowlist.                                                                                       |
| 8   | Dojah has no documented event id or retry policy.                                                                                                              | Idempotency key = `sha256(raw body)`; state machine on `reference_id` that ignores non-terminal → older transitions; re-fetch via `GET /api/v1/kyc/verification?reference_id=` before granting access. |
| 9   | Exact CKB reserve for an RUSD (32-byte args) channel.                                                                                                          | Keep ≥ 600 CKB on-chain per UDT channel opened; check the error message if insufficient.                                                                                                               |
| 10  | `hash_algorithm` choice.                                                                                                                                       | Omit (default `ckb_hash`); set `sha256` only if a payer requires it.                                                                                                                                   |

---

## Observed on the live node (2026-12-15, fnn `0.10.1` commit `d9b6bbd-dirty`, testnet, 0 channels)

Checked with read-only RPCs, `new_invoice`, and `send_payment` with `dry_run: true` only.

1. **cWBTC is whitelisted on our node** (contradicts §6 / Gotcha 10). `node_info.udt_cfg_infos` has two entries:
   RUSD (`auto_accept_amount 0x3b9aca00` = 10 RUSD, cell dep via `type_id` args `0x97d30b72…8b0f`) and cWBTC
   (script as in `src/config/assets.ts`, `auto_accept_amount 0x5f5e100` = 1 cWBTC, cell dep `out_point` tx `0xbf6fb538…7f5f` index `0x0`, `dep_type code`).
   `open_channel_auto_accept_min_ckb_funding_amount` and `auto_accept_channel_ckb_funding_amount` are both `0x2540be400` (100 CKB).
2. **Invoice `attrs`** (from `new_invoice`, `parse_invoice`, `get_invoice` alike), in this order: `description`, `expiry_time` (hex **seconds**),
   `final_htlc_minimum_expiry_delta` (`0x927c00`), `udt_script` (UDT only), `payee_public_key` (no `0x`). There is **no `hash_algorithm` attr** unless one is requested.
   `data.timestamp` is ms since epoch, so expiry = `timestamp + expiry_time*1000`.
3. **`udt_script` is a molecule-encoded `Script` table**, e.g. RUSD:
   `0x55000000 10000000 30000000 31000000 <32-byte code_hash> 01 20000000 <32-byte args>` =
   total size (u32 LE) | 3 field offsets | code_hash | hash_type byte (`0` data, `1` type, `2` data1, `4` data2) | args as u32-LE-length-prefixed bytes.
   `src/fiber/client.ts` decodes it and maps it back to an asset via `assetForUdtScript`. CKB invoices have no `udt_script` attr.
4. `get_invoice` returns `{ invoice_address, invoice, status }`; `parse_invoice` returns `{ invoice }` only. The invoice string's HRP carries the amount (`fibt123451p…` for 12345 units).
5. **Error strings** (all JSON-RPC `code: -32000`):
   - `get_invoice` unknown hash: `invoice not found`
   - `get_payment` unknown hash: `InvalidParameter: Payment session not found: Hash256(0x…)`
   - `parse_invoice` garbage: `Bech32 error: invalid character (code=b)`
   - `send_payment` to our own invoice: `Send payment error: Failed to build route, Feature not enabled: allow_self_payment is not enabled, can not pay to self`
   - `send_payment` without liquidity: `Send payment error: Failed to build route, Insufficient balance: max outbound liquidity 0 is insufficient, required amount: <amount>`
   - keysend with `payment_hash`: `InvalidParameter: Failed to validate payment request: "keysend payment should not have payment_hash"` → for keysend the node chooses the hash; we only learn it from the `send_payment` result.
6. `send_payment` (dry run) accepts `max_fee_amount` + `max_fee_rate` + `timeout` + `udt_type_script` together (validation passes and it fails only at route building).
   **Decision (open question 3):** we send both: `max_fee_rate` = `FIBER_MAX_FEE_RATE_PER_THOUSAND`, and `max_fee_amount` = our fee reserve
   `ceil(amount × rate / 1000)` (min 1) in the payment asset's base units. Fees for a UDT payment are charged in that UDT, so the reserve is in the same unit;
   if the node ever reports `fee` above the reserve, settlement charges the user only the reserve and logs an error (reconciliation will show the gap).
7. `graph_nodes` shows several testnet peers already on `0.11.0-rc1/rc2` advertising RUSD in their `udt_cfg_infos` (param `limit` is hex).

## SUSD (added 2026-12-15)

- **What:** Sapa USD, a community testnet stablecoin (https://github.com/truthixify/susd), **not** an official Nervos asset. It is advertised by 5 nodes in `graph_nodes`, including `susd-pudge-hub` and `fibernuts-susd`, all running fnn 0.11.0-rc2.
- **Script:** xUDT `code_hash 0x25c29dc3…75bb`, `hash_type type`, `args 0x6ff0537e5c2510e58ecf8c82766d42e8ff281c993a90189b85178ba6ee19cdc000000000`. The cell dep is the xUDT type_id `0x44ec8b96…a0ae`.
- **Decimals:** 8, from the project's `https://susd.truthixify.dev/api/token.json`.
- **Faucet:** https://susd.truthixify.dev. Paste a `ckt1…` address and receive 500 SUSD; the issuer funds the cell capacity.
- **Version compatibility:** our fnn 0.10.1 payer node connects as a peer to `fibernuts-susd` (0.11.0-rc2) without problems.
- **Channel to `fibernuts-susd`:** it advertises `auto_accept_amount: null` for SUSD in `graph_nodes.udt_cfg_infos`, so it never accepts inbound SUSD channels. Check a peer's `udt_cfg_infos` before opening a UDT channel. Our attempt (2026-12-15) stayed in `NegotiatingFunding` and was abandoned with `abandon_channel`.
- **Working route (2026-12-15):** we dripped 500 SUSD from the faucet (`POST https://susd.truthixify.dev/api/faucet/drip {address}`) to our node's L1 address, connected to `susd-pudge-hub` (`/ip4/143.198.77.158/tcp/8228/p2p/QmNb3v9r2ewLpb5LQM2eQz57gR2CZrKgy12SWg3XroEon1`, auto_accept 0), and opened a 200 SUSD public channel from our node. It reached ChannelReady in about 2 minutes. A 1 SUSD invoice to `fibernuts-susd` was then paid through the app, routed ours → hub → fibernuts, with a fee of 0.001 SUSD.
- **The hub's "request inbound channel" endpoint** needs a public multiaddr for our node, so it doesn't work behind NAT. Outbound channels only need an outbound connection.
- **Live result:** the SUSD channel payer → ours (fnn 0.10.1 on both ends) opened fine and carried a real 5 SUSD deposit.

## Channel keeper (added 2026-12-16)

- **Incident:** on 2026-12-16 at 03:18 UTC the node force-closed the public SUSD channel to `susd-pudge-hub` (`UNCOOPERATIVE_LOCAL`). The host was asleep, the peer link dropped, and once reconnected the node logged "has spent over 300000 ms waiting for channel recovery, shutting down it forcefully". With no public SUSD channel left, every payment to `fibernuts-susd` failed with `PathFind error: no path found`.
- **Fix:** `src/workers/channel-keeper.worker.ts` runs `maintainChannels` (`src/modules/liquidity/liquidity.service.ts`) at startup and every `CHANNEL_KEEPER_INTERVAL_MS` (60 s). On each pass it:
  - redials peers of our public channels (`connect_peer` with `save: true`);
  - for each asset, checks that ready public channels hold at least `minOutbound` (`src/config/liquidity.ts`). If not, it opens a public channel from the node's on-chain wallet with the first peer that isn't cooling down;
  - abandons opens that are still `NegotiatingFunding` after 15 minutes;
  - funds **one channel at a time**: two concurrent funding txs picked the same wallet cells and one failed with "capacity not enough".
- The on-chain wallet balance comes from the CKB indexer (`get_cells` on `node_info.default_funding_lock_script`) in `src/ckb/client.ts` (`CKB_RPC_URL`).
- A Postgres advisory lock means only one API process opens channels. `GET /health/liquidity` shows the latest pass.
- The keeper can only create **outbound** liquidity. Inbound (receiving deposits) builds up as we pay out through a channel, or when a peer opens a channel to us.
- **Peer discovery (2026-12-16):** the `preferredPeers` in `config/liquidity.ts` are tried first. After them come peers found in `graph_nodes`/`graph_channels`, unless `CHANNEL_PEER_DISCOVERY=false`. A discovered peer must:
  - announce a plain TCP address,
  - auto-accept the asset at or below our funding amount,
  - not be a bootnode, our own node, or in `CHANNEL_PEER_BLOCKLIST`.

  They are ranked by public channel count in that asset, and the keeper considers at most 5.

- **Down peers:** `connect_peer` returns before the dial finishes, so a peer that is still not in `list_peers` 90 s after the request counts as down and is cooled down for 15 minutes, like a refused open.
- **Malformed gossip:** graph entries that don't parse are skipped one by one. Some nodes (e.g. `marketplace-lsp`) announce whitelist args as a pattern (`^0x6ff0…$`). These are matched against our scripts, capped at 200 characters.
- `npm run channels` prints the candidate order for each asset.
