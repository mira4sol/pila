# Pila backend

Regional payment API on [Fiber Network](https://www.fiber.world/docs) (Nervos CKB **testnet**). One Fiber node holds the funds for all users; each user has a server-side wallet, which is a set of accounts in a double-entry ledger, one per asset.

Stack: Node 22+, Express 5, TypeScript (strict), Drizzle ORM, PostgreSQL, Zod, Resend (email OTP), Dojah (KYC).

Assets: **CKB**, **RUSD** and **SUSD** (stablecoins) and **cWBTC** (wrapped BTC). All use testnet type scripts and 8 decimals. Countries and currencies are listed in `src/config/markets.ts`.

Fiber RPC facts, with sources: [`docs/fiber-notes.md`](docs/fiber-notes.md).

## Setup

```bash
npm install
cp .env.example .env      # then fill it in, see below
npm run db:push        # syncs src/db/schema.ts, then applies src/db/sql/ledger-invariants.sql
npm run db:seed
npm run dev               # or: npm run build && npm start
```

`db:push` has no migration files: Drizzle diffs `src/db/schema.ts` against the database. When a change could lose data or looks like a rename, it asks interactively, so run it in a real terminal. The ledger triggers live in `src/db/sql/ledger-invariants.sql` and are re-applied on every push.

The server refuses to start if the config is invalid, if the database is unreachable, if the Fiber node is not on CKB testnet (checked via its genesis `chain_hash`), or if the node does not whitelist every UDT in `src/config/assets.ts`.

### Environment

| Var                                                                                        | Notes                                                                                                          |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                                             | Postgres connection string                                                                                     |
| `JWT_SECRET`, `JWT_TTL_SECONDS`                                                            | HS256 secret (≥ 32 chars). Generate with `openssl rand -hex 32`                                                |
| `OTP_TTL_SECONDS`, `OTP_MAX_ATTEMPTS`                                                      | OTP lifetime and the number of wrong guesses allowed                                                           |
| `RESEND_API_KEY`, `EMAIL_FROM`                                                             | `EMAIL_FROM` must be on a domain verified in Resend                                                            |
| `FIBER_RPC_URL`, `FIBER_NETWORK`                                                           | Node RPC; network must be `testnet`                                                                            |
| `FIBER_MAX_FEE_RATE_PER_THOUSAND`                                                          | Routing-fee cap and reserve, per thousand of the amount (5 = 0.5%)                                             |
| `FIBER_INVOICE_EXPIRY_SECONDS`, `FIBER_PAYMENT_TIMEOUT_SECONDS`, `WORKER_POLL_INTERVAL_MS` | Deposit invoice lifetime, payment timeout and worker poll interval                                             |
| `DOJAH_WIDGET_ID`                                                                          | Returned to the client to open the Dojah EasyOnboard widget (no App ID needed: we never call Dojah's REST API) |
| `DOJAH_WEBHOOK_SECRET`                                                                     | Dashboard → Developers → Webhooks → Secret. **Not** the API secret key                                         |
| `DOJAH_WEBHOOK_IP_ALLOWLIST`                                                               | Optional, comma separated (Dojah sends from `135.119.89.106`)                                                  |
| `SEED_USER_EMAIL`, `SEED_USER_2_EMAIL`                                                     | The two seed users. Use real inboxes: the verify scripts log in with OTPs                                      |
| `API_BASE_URL`, `PAYER_FIBER_RPC_URL`                                                      | Verify scripts only. The payer is a second testnet node with channels to ours                                  |

## Fiber node, testnet funds and channels

The node runs in Docker (`nervos/fiber:0.10.1`) with its data in `/Users/mira/fiber-node`. Its RPC has no auth, so it is published on **127.0.0.1 only**. Inside the container the RPC binds to the container's fixed IP (`172.30.0.10` on the `fibernet` network), because fnn refuses public binds without biscuit auth.

1. **Find the node's funding address.** `node_info.default_funding_lock_script` encodes to a `ckt1…` address. The current node's address is `ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqt5h7plnrvk8l0tctamhhjlncz53ds7dkgpn5nq3`.
2. **Get funds:**
   - CKB: https://faucet.nervos.org (up to 300k CKB a month per address)
   - cWBTC: https://faucet-cwbtc.ckb.dev (100 cWBTC per request)
   - SUSD: https://susd.truthixify.dev (community faucet, 500 SUSD per claim, paste a `ckt1…` address)
   - RUSD: https://testnet0815.stablepp.xyz/faucet. It can't send to an address directly: claim into a JoyID testnet wallet, then transfer to the node address.
3. **Open channels.**
   - **Receiving deposits needs inbound liquidity.** That means a peer funds a channel to us, or we first send funds out.
   - **Sending needs outbound liquidity.**
   - The public testnet nodes (`bottle`, `bracer`) auto-accept CKB channels of **≥ 500 CKB**. Bootnodes are for discovery only and can't hold channels.

```bash
rpc() { curl -s -X POST http://127.0.0.1:8227 -H 'content-type: application/json' \
  -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"$1\",\"params\":$2}"; }
rpc connect_peer '[{"address":"/dns4/bottle.fiber.channel/tcp/8119/p2p/QmXen3eUHhywmutEzydCsW4hXBoeVmdET2FJvMX69XJ1Eo","pubkey":"02b6d4e3ab86a2ca2fad6fae0ecb2e1e559e0b911939872a90abdda6d20302be71"}]'
rpc open_channel '[{"pubkey":"02b6d4e3ab86a2ca2fad6fae0ecb2e1e559e0b911939872a90abdda6d20302be71","funding_amount":"0x174876e800","public":true}]'   # 1000 CKB
rpc list_channels '[{}]'
```

**Payer node (local testing).** A second node, `fiber_payer`, has its data in `/Users/mira/fiber-payer`, its RPC on `127.0.0.1:8237`, and its own key and password (`.password`, chmod 600). It has direct CKB, cWBTC and SUSD channels to our node, plus a public SUSD channel to `fibernuts-susd` for routing to the wider network, so the verify scripts can pay our deposit invoices and receive our external payments. To test RUSD, fund the payer with RUSD, then open an RUSD channel from it to our node.

## Seeding

`npm run db:seed` does the following:

- Creates the system accounts (`node_float`, `pending_outbound`, `fees`) for every asset.
- Creates the two seed users with `SEED_USER_EMAIL` and `SEED_USER_2_EMAIL`, through the same service the API uses. Each user gets one account per asset, all starting at zero.
- Marks both users KYC-verified in a clearly labelled, seed-only step.

Running it twice creates nothing new, and it refuses to run with `NODE_ENV=production`. Balances only change through real testnet deposits.

## Logging in from the CLI

```bash
npm run login                  # seed user 1: emails a code, asks for it, saves the JWT
npm run login -- --user=2      # seed user 2
npm run login -- --email=a@b.c # any user
npm run login -- --print-token # also print `export TOKEN=...` for curl
```

Without a terminal (CI, scripts), it's two steps: `npm run login -- --request`, then `npm run login -- --otp=123456`. The JWT is saved in `.local/verify-tokens.json` (gitignored, mode 600), and a valid saved token is reused. Any script can use it:

```ts
import { getSession } from './verify/lib/session.js';
const { token } = await getSession(email); // saved token, or an OTP login if none
```

To get a deposit invoice for a logged-in user, run `npm run deposit:invoice`. It creates a 1-unit deposit through `POST /v1/deposits` (SUSD by default; `--asset=CKB`, `--user=2` or `--email=…` to change it), prints the invoice and saves it to `.local/deposit-invoice.txt`.

## Verify scripts

These send real HTTP requests to a running server (`API_BASE_URL`). There is no OTP bypass: each script asks for the code from the email, or you pass it with `--otp1=… --otp2=…`. Tokens are cached in `.local/` so you enter each code once.

```bash
npm run dev                 # in one terminal
npm run verify              # everything: auth → kyc → deposits → transfers → ledger
npm run verify:auth         # or one area at a time
npm run verify:kyc
npm run verify:deposits     # --skip-assets=RUSD if no RUSD liquidity yet
npm run verify:transfers
npm run verify:ledger       # includes reconciliation
npm run verify:l1           # L1 deposit + withdrawal on testnet (several minutes)
npm run reconcile           # reconciliation on its own
```

Deposits are paid by the payer node when `PAYER_FIBER_RPC_URL` is set. Otherwise the script prints the invoice and waits for you to pay it.

## API

All routes are under `/v1`. Errors always look like `{ "error": { "code", "message", "details?" } }`. Amounts are decimal strings in display units and always come with an `asset`.

| Method & path                                                                  | Auth                       | Notes                                                                                                     |
| ------------------------------------------------------------------------------ | -------------------------- | --------------------------------------------------------------------------------------------------------- |
| `POST /auth/otp/request` `{email}`                                             | –                          | 202 always (rate-limited)                                                                                 |
| `POST /auth/otp/verify` `{email, code}`                                        | –                          | Logs in, creating the user if new → `{accessToken, user, isNewUser}`                                      |
| `GET/PATCH /me`                                                                | JWT                        | Profile. `PATCH {country, defaultCurrency?}`                                                              |
| `POST /kyc/session`, `GET /kyc/status`                                         | JWT                        | Dojah widget params, KYC state                                                                            |
| `POST /webhooks/dojah`                                                         | HMAC                       | Dojah results                                                                                             |
| `GET /assets`                                                                  | –                          | Supported assets                                                                                          |
| `GET /wallet/balances`, `GET /wallet/transactions`                             | JWT                        | Balance per asset, ledger history                                                                         |
| `GET /wallet/total`                                                            | JWT                        | Total wallet value in USD, with price and value per asset                                                 |
| `GET /payment-links/:shortId`                                                  | none (rate-limited per IP) | Payment details for a deposit, looked up by its short id                                                  |
| `POST /deposits` `{asset, amount}`                                             | JWT + Idempotency-Key      | → Fiber invoice + QR data URL                                                                             |
| `POST /transfers` `{asset, amount?, to}`                                       | JWT + Idempotency-Key      | One send endpoint: `to` is an email, a Fiber invoice or a node pubkey; the server picks internal or Fiber |
| `POST /transfers/internal` `{asset, amount, recipient:{email}\|{userId}}`      | JWT + Idempotency-Key      | Instant ledger move                                                                                       |
| `POST /transfers/external` `{asset, amount?, destination:{invoice}\|{pubkey}}` | JWT + Idempotency-Key      | Pays a Fiber invoice, or keysend to a node pubkey                                                         |
| `GET /deposits/:id`, `GET /transfers`, `GET /transfers/:id`                    | JWT                        | Status                                                                                                    |
| `GET /deposits/l1/address`                                                     | JWT                        | The user's CKB testnet (L1) deposit address + QR data URL, created on first call                          |
| `GET /deposits/l1`, `GET /deposits/l1/:id`                                     | JWT                        | L1 deposits seen at that address: `pending` until confirmed, then `credited`                              |
| `POST /transfers/onchain` `{asset, amount, address}`                           | JWT + Idempotency-Key      | Withdrawal to a CKB testnet address (`POST /transfers` with `to: "ckt1…"` does the same)                  |
| `POST /transfers/onchain/preview` `{asset, amount?, address}`                  | JWT                        | Minimum, network fee and whether it can be sent, before confirming                                        |

## Ledger model

Every movement is one ledger transaction: ≥ 2 entries, one asset, debits = credits. Each user and system account is per asset.

- **Where it's enforced:** in `postLedgerTransaction`, and in Postgres by a deferred constraint trigger.
- **Cached balances:** updated in the same DB transaction as the entries, with account rows locked in id order. They can never go negative (check constraint), and an overdraft returns `422 INSUFFICIENT_FUNDS`.
- **Immutable history:** entries are never updated or deleted (DB triggers). Corrections are new transactions.

| Account            | Normal side | Meaning                                  |
| ------------------ | ----------- | ---------------------------------------- |
| `user`             | credit      | What we owe the user                     |
| `pending_outbound` | credit      | Reserved for in-flight external payments |
| `fees`             | credit      | Routing-fee clearing                     |
| `node_float`       | debit       | Funds the node holds for users           |

```
Deposit          payer ──Fiber──▶ node        Dr node_float A          Cr user A
Internal         user A ─────────▶ user B     Dr sender A              Cr recipient A
External
  reserve        user ──▶ pending              Dr user A+M              Cr pending_outbound A+M
  send_payment   node ──Fiber──▶ destination   (worker polls get_payment)
  success        pending ──▶ node_float, fees, user
                                               Dr pending_outbound A+M  Cr node_float A, Cr fees F, Cr user M−F
                 fees ──▶ node_float           Dr fees F                Cr node_float F
  failure        pending ──▶ user              Dr pending_outbound A+M  Cr user A+M
A = amount, M = max routing-fee reserve, F = actual fee (from get_payment)
```

**Idempotency**

- **API requests:** every money-moving POST needs an `Idempotency-Key` header.
  - The same key with the same body replays the stored response.
  - The same key with a different body returns `422`.
  - A key whose request is still running returns `409`.
  - 5xx responses release the key so the client can retry.
- **Ledger postings:** each transaction has a unique reference key (`deposit:<payment_hash>`, `transfer:<id>`, `ext:<id>:reserve|settle|fee|reverse`). Worker retries and duplicate poll results therefore can't post twice.
- **Webhooks:** deduplicated through `webhook_events`.

**Worker.** The in-process worker (`src/workers/settlement.worker.ts`) polls open invoices and pending external payments. It reads everything it needs from the database, so it picks up where it left off after a restart.

**Reconciliation.** `npm run reconcile` checks three things:

- every cached balance equals the sum of its entries
- every asset's ledger nets to zero
- the node holds at least `node_float` per asset (the sum of `local_balance` over ready channels)

The node also holds the operator's own channel capital. That surplus is reported as operator liquidity, not counted as a mismatch.

## Adding a new asset

1. Add the UDT to the node's `ckb.udt_whitelist` in `config.yml` (type script + cell deps) and restart the node. Peers must whitelist it too.
2. Add one entry to `ASSETS` in `src/config/assets.ts`: symbol, name, kind, decimals and the testnet type script.
3. Run `npm run db:seed` to create the system accounts for the new asset. User accounts are created on demand.

Nothing else changes: validation, invoices, payments, balances and reconciliation all read from the registry.

## Testing the Dojah webhook locally

1. Expose the server: `cloudflared tunnel --url http://localhost:3000` (or `ngrok http 3000`).
2. In the Dojah dashboard, set the webhook URL to `https://<tunnel>/v1/webhooks/dojah`, or subscribe via API (see `docs/fiber-notes.md` §9), and copy the webhook **secret** into `DOJAH_WEBHOOK_SECRET`.
3. Call `POST /v1/kyc/session` as a user and open the Dojah widget with the returned `referenceId`.
4. To test without Dojah: `npm run verify:kyc` signs sample payloads exactly as Dojah does (hex HMAC-SHA256 of the raw body, header `x-dojah-signature`).

The webhook verifies the signature over the raw bytes before parsing anything. It returns 401 on a bad signature and 200 quickly on a valid one. A user is marked `verified` only when the session is `Completed`, the top-level `status` is true and every step passed.

## USD valuation

`GET /v1/wallet/total` values each balance in USD and adds them up. Stablecoins (RUSD, SUSD) are fixed at $1. CKB and cWBTC use live CoinGecko prices (`nervos-network`, `bitcoin`), cached for `PRICE_CACHE_SECONDS`. Testnet tokens have no market of their own, so these are the mainnet prices of what they represent. The price source for each asset is the `price` field in `src/config/assets.ts`.

```json
{
  "totalUsd": "4.01",
  "complete": true,
  "pricesAsOf": "2026-12-16T07:23:01.409Z",
  "pricesStale": false,
  "assets": [
    {
      "asset": "CKB",
      "amount": "4.5",
      "baseUnits": "450000000",
      "priceUsd": "0.001265",
      "priceSource": "market",
      "valueUsd": "0.01"
    },
    {
      "asset": "SUSD",
      "amount": "4",
      "baseUnits": "400000000",
      "priceUsd": "1",
      "priceSource": "fixed",
      "valueUsd": "4.00"
    }
  ]
}
```

If the price API is unreachable, the last known prices are used and `pricesStale` is `true`. If no price was ever fetched, that asset's `priceUsd` and `valueUsd` are `null`, and `complete` is `false` when the asset has a balance.

## L1 (CKB testnet) deposits and withdrawals

Besides Fiber invoices, users can deposit to and withdraw from ordinary CKB testnet addresses. It is on when `L1_WALLET_SEED` is set (32 bytes hex). Each user's deposit key and Pila's hot wallet key are derived from that seed, and no private key is stored, so back the seed up and never change it once used.

- **Deposits.** `GET /v1/deposits/l1/address` gives each user their own address. The L1 worker (every `L1_POLL_INTERVAL_MS`) records each cell that arrives there as a `pending` deposit. After `L1_CONFIRMATIONS` blocks it credits the user once (`deposit` ledger transaction, reference `l1deposit:<txHash>:<index>`), then sweeps the cell into the hot wallet. Plain CKB cells and cells of a supported UDT are credited. For a token deposit, the CKB that the sender locked in the cell goes to Pila. Any other cell is ignored.
- **Which addresses get scanned.** Checking every address on every poll costs one RPC call per user, so the worker splits them. *Hot* addresses are scanned on every poll: the user opened their deposit address in the last `L1_WATCH_WINDOW_MS` (30 min), or the address holds a deposit that is still confirming or unswept. Each `GET /v1/deposits/l1/address` call restarts that window. All other addresses are *idle*: rescanned every `L1_IDLE_SCAN_INTERVAL_MS` (10 min), oldest `scanned_at` first, at most `L1_IDLE_SCAN_BATCH` (50) per poll. A deposit sent while nobody is watching is still found, just later. The log warns `L1 idle scan backlog` when more idle addresses are due than the batch can keep up with.
- **Withdrawals.** The hot wallet builds and signs the transaction first, so the exact CKB network fee is known. The transfer (with the signed transaction), the reserve of amount + fee, and then the broadcast follow, in that order. The worker settles it after `L1_CONFIRMATIONS` blocks. It refunds the user if the node rejects the transaction, and rebroadcasts it if the node has lost it. A CKB withdrawal must be at least 61 CKB (one cell's own size). For a token withdrawal, Pila's CKB pays the fee and the ~143 CKB the new token cell needs; the user is charged nothing extra.
- **Ledger.** `node_float` is what Pila holds for users on both rails, so CKB deposited on L1 can be sent over Fiber and the other way round. Reconciliation (`npm run reconcile`) adds L1 holdings (hot wallet + credited deposits not yet swept) to the channel balances. Each rail needs its own liquidity: fund the hot wallet so it can pay withdrawals beyond what has been deposited on L1.
- Only testnet `ckt1…` addresses with a well-known lock (secp256k1, multisig, ACP, Omnilock, JoyID, PW, Nostr) are accepted. L1 transactions are built one at a time in one process (the pm2 config runs a single instance).

Scripts (the "outside wallet" is a local test key in `.local/l1-test-payer.key`; fund it at https://faucet.nervos.org):

```bash
npm run l1:wallet -- --new-payer      # hot wallet address/balances; creates the test payer key
npm run l1:wallet -- --fund-hot=1000  # send test CKB to the hot wallet
npm run l1:deposit -- --amount=200    # test payer -> user's deposit address, waits until credited
npm run l1:withdraw -- --amount=100   # user's balance -> test payer (or --to=ckt1…), waits until confirmed
npm run verify:l1                     # address, validation, internal routing, deposit + withdrawal on chain
```

## Payment links

Each deposit invoice gets a random 10-character `shortId`, returned by `POST /v1/deposits` and `GET /v1/deposits/:id`. The server doesn't build links. The frontend shows its own, such as `https://pila.cash/payment/<shortId>`, and that page fetches the payment details from `GET /v1/payment-links/:shortId`, which needs no login:

```json
{
  "shortId": "W6EmAsddlX",
  "status": "open",
  "asset": "SUSD",
  "assetName": "Sapa USD Stablecoin",
  "amount": "1",
  "network": "testnet",
  "invoice": "fibt1000000001…",
  "qrData": "data:image/png;base64,…",
  "expiresAt": "2026-12-16T09:01:46.138Z",
  "paidAt": null
}
```

- `invoice` and `qrData` are only present while the status is `open`. Once it is `paid` or `expired` they are `null`, so the page shows the status instead of an invoice that can no longer be paid. A link past its expiry reads `expired` even before the worker marks it.
- It never shows who receives the payment: no email, user id or payment hash.
- It is rate-limited to 60 requests a minute per IP and sent with `Cache-Control: no-store`. A 10-character base62 id has about 59 bits of randomness, so ids cannot be guessed.
- Deposits created before short ids existed have `shortId: null`.

## Sending: one endpoint

`POST /v1/transfers` takes whatever the user typed in "send to" as `to`:

| `to`                                                          | Route                                                                                                          | Response                                                |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| A Pila user's email (`amount` required)                       | Ledger move, instant, no fee                                                                                   | `201`, `kind: "internal"`                               |
| A deposit invoice Pila issued to another user                 | The invoice is cancelled on the node, then a ledger move; the recipient's deposit and payment link show `paid` | `201`, `kind: "internal"`                               |
| Any other Fiber invoice, or a node pubkey (`amount` required) | Fiber payment: funds are held, then settled or refunded                                                        | `202`, `kind: "external"`; poll `GET /v1/transfers/:id` |
| A CKB testnet address `ckt1…` (`amount` required)             | L1 transaction from the hot wallet: funds are held, then settled once confirmed or refunded                    | `202`, `kind: "onchain"`, `txHash`; poll                |
| Another Pila user's L1 deposit address                        | Ledger move, instant, no fee (nothing goes on chain)                                                           | `201`, `kind: "internal"`                               |

A node cannot pay its own invoice, which is why a Pila invoice has to be settled in the ledger. The cancel and the ledger move happen while the deposit row is locked, so neither an outside payer nor the worker can settle or close it at the same time. Paying your own invoice, or one that is already paid or expired, returns `422`. `/transfers/internal` and `/transfers/external` still work, and `/external` settles Pila invoices the same way.

`npm run verify:send` tests all three routes. The Pila-invoice case needs user 2 to be logged in, because they issue the invoice; without that login it is skipped.
