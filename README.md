# Pila

Pila is a custodial payment wallet built on [Nervos CKB](https://www.nervos.org/) and the [Fiber Network](https://www.fiber.world/docs) (CKB testnet). Users sign in with an email one-time code and can hold, send, and receive **CKB**, **sUSD**, **rUSD**, and **cWBTC** without running a Fiber node, opening payment channels, or managing seed phrases.

On top of Fiber Network payments, Pila supports shareable payment links, CKB L1 testnet deposits and withdrawals, offline-capable Nearby Pay over NFC and Bluetooth in the Android/iOS Capacitor apps, NGN and USD bank withdrawals (simulated via Anchor sandbox), and a built-in testnet faucet for trying the app right away.

## System design

![Pila system design](docs/system-design.png)

Source diagram: [`docs/system-design.svg`](docs/system-design.svg). Detailed Fiber RPC notes and testnet UDT scripts: [`docs/fiber-notes.md`](docs/fiber-notes.md).

### Repository layout

- `backend/`: Express 5 + TypeScript API, Drizzle ORM + PostgreSQL double-entry ledger, Fiber JSON-RPC client, CKB L1 wallet/indexer client, Anchor BaaS client, and background workers. See [`backend/README.md`](backend/README.md) and [`backend/DEPOSITS.md`](backend/DEPOSITS.md).
- `client/`: React 19 + TanStack Router + TanStack Query + Zustand + Tailwind CSS v4 web app, wrapped with Capacitor 9 for Android and iOS (with native BLE/NFC Nearby Pay plugins).
- `docs/`: Architecture diagrams and Fiber node implementation notes.

### Ledger and workers

All balances live in a double-entry PostgreSQL ledger (`accounts`, `ledger_transactions`, `ledger_entries`). Every movement posts at least two entries in integer base units (8 decimals) where debits equal credits, enforced both in `postLedgerTransaction` and by deferred PostgreSQL constraint triggers (`backend/src/db/sql/ledger-invariants.sql`). Ledger rows are append-only, account balances cannot go negative, and money-moving POST endpoints require an `Idempotency-Key` header.

Four in-process workers run alongside the API:

- **Settlement worker** (`settlement.worker.ts`): Polls the Fiber node for open deposit invoices and pending outbound payments, credits paid deposits, settles or refunds outbound payments, and expires stale invoices.
- **Channel keeper** (`channel-keeper.worker.ts`): Checks channel liquidity per asset, discovers peers, and opens public testnet channels when on-chain balances allow.
- **L1 worker** (`l1.worker.ts`): Scans user CKB testnet deposit addresses, credits confirmed deposits after `L1_CONFIRMATIONS` blocks, sweeps cells into the hot wallet, and tracks L1 withdrawals.
- **Offramp worker** (`offramp.worker.ts`): Submits and verifies Anchor sandbox payouts, settling crypto to `treasury` on completion or reversing back to the user on failure.

## How Pila uses Fiber Network

Pila runs a single Fiber node (`nervos/fiber:0.10.1`, CKB testnet) behind the backend. Only `backend/src/fiber/client.ts` talks to the node over localhost JSON-RPC.

- **Startup checks (`node_info`)**: Before listening, the server checks that the node is on CKB testnet (by genesis `chain_hash`) and that every UDT in `backend/src/config/assets.ts` is present in the node's `udt_whitelist`.
- **Deposits and payment links (`new_invoice`, `get_invoice`, `cancel_invoice`)**: `POST /v1/deposits` checks inbound channel room (`list_channels`) and asks the node for a `Fibt` invoice with the asset's UDT type script (or native CKB). Each invoice gets a 10-character `shortId` served publicly at `/payment/<shortId>` via `GET /v1/payment-links/:shortId`. When the settlement worker sees `Paid`, it posts `Dr node_float / Cr user`.
- **Smart send routing (`parse_invoice`, `send_payment`, `get_payment`)**: `POST /v1/transfers` accepts an email, a Fiber invoice, a Fiber node pubkey, or a CKB `ckt1...` address.
  - Paying another Pila user's email, Pila-issued invoice, or Pila L1 deposit address settles instantly on the internal ledger with zero fee (for Pila invoices, the server cancels the open Fiber invoice first while locking the deposit row).
  - External Fiber invoices and pubkeys run `send_payment` with `dry_run: true` for route and fee estimation, reserve `amount + max_fee` in `pending_outbound`, call `send_payment`, and settle or refund via `get_payment` polling.
- **Channel management (`list_channels`, `list_peers`, `connect_peer`, `open_channel`, `abandon_channel`)**: The channel keeper monitors outbound and inbound liquidity across ready channels and reports status at `GET /health/liquidity`.
- **Reconciliation (`npm run reconcile`)**: Verifies zero cached-balance drift, zero net sum across every asset in the ledger, and checks that Fiber channel `local_balance` plus L1 holdings cover `node_float`.

## Requirements

- **Node.js** 22+ and **npm**
- **PostgreSQL** 16+
- **Fiber node** (`nervos/fiber:0.10.1`) running on CKB testnet with JSON-RPC reachable on localhost (default `http://127.0.0.1:8227`) and UDT whitelist entries for `RUSD`, `SUSD`, and `cWBTC` (see [`backend/README.md`](backend/README.md) and [`docs/fiber-notes.md`](docs/fiber-notes.md))
- **Resend** account and verified sender domain (for email OTP sign-in and receipts)
- **Dojah** widget ID and webhook secret (for KYC before bank withdrawals)
- **Anchor** sandbox API key, business customer ID, and NGN/USD source account IDs (for simulated bank payouts)

Optional:

- `L1_WALLET_SEED` (32-byte hex) to enable CKB L1 testnet deposit addresses and withdrawals
- `PAYER_FIBER_RPC_URL` (second funded testnet Fiber node) for automated deposit/transfer verification scripts

## Running locally

### 1. Backend

```bash
cd backend
npm install
cp .env.example .env
```

Fill in the required variables in `backend/.env` (see Configuration examples below), then push the schema, seed system accounts and test users, and start the API:

```bash
npm run db:push
npm run db:seed
npm run dev
```

The API listens on `PORT` (default `4000` in `.env.example`, or `5000` if matching `client/.env.example`). Verify it is up:

```bash
curl http://localhost:5000/health
```

### 2. Frontend (web)

In a second terminal:

```bash
cd client
npm install
cp .env.example .env
```

Make sure `VITE_API_URL` in `client/.env` matches the backend port (for example `http://localhost:5000`), and that `http://localhost:3000` is included in `CORS_ORIGINS` in `backend/.env`. Then start the Vite dev server:

```bash
npm run dev
```

Open `http://localhost:3000`.

### 3. Try the demo flow

1. Open `/login`, enter your email, and sign in with the 6-digit OTP sent via Resend.
2. Open **Faucet** (`/app/faucet`) and claim **5 sUSD** and **100 CKB** (each token has its own 1-hour timer, so you can claim both back to back).
3. Check **Home** (`/app`) and **Transactions** (`/app/transactions`) to see the updated balances and recorded faucet transactions.
4. Test **Deposit** (creates a Fiber invoice + QR + shareable `/payment/<shortId>` link, or a CKB L1 deposit address if `L1_WALLET_SEED` is set) and **Withdraw** (send to another Pila email for free, pay an external Fiber invoice, send to a `ckt1...` address, or run a simulated NGN/USD bank withdrawal after KYC).

### 4. Android / iOS (Capacitor)

```bash
cd client
npm run cap:sync
npm run cap:android   # opens Android Studio
# or: npm run cap:ios # opens Xcode
```

Native Capacitor builds skip the web landing page and boot directly into `/app` (redirecting to `/login` when signed out).

## Configuration examples

### `backend/.env`

Full documented list is in [`backend/.env.example`](backend/.env.example). Minimal working set:

```env
NODE_ENV=development
PORT=5000
CORS_ORIGINS=http://localhost:3000,https://localhost,capacitor://localhost

DATABASE_URL=postgres://postgres:password@localhost:5432/pila

JWT_SECRET=replace_with_openssl_rand_hex_32
JWT_TTL_SECONDS=2592000
OTP_TTL_SECONDS=300
OTP_MAX_ATTEMPTS=5

RESEND_API_KEY=re_xxxxxxxxx
EMAIL_FROM=no-reply@yourdomain.com

FIBER_RPC_URL=http://127.0.0.1:8227
FIBER_NETWORK=testnet
CKB_RPC_URL=https://testnet.ckbapp.dev/

# Optional: set 32 bytes hex to enable CKB L1 deposits and withdrawals
L1_WALLET_SEED=

DOJAH_WIDGET_ID=your_widget_id
DOJAH_WEBHOOK_SECRET=your_webhook_secret

ANCHOR_API_KEY=your_anchor_sandbox_key
ANCHOR_BASE_URL=https://api.sandbox.getanchor.co
ANCHOR_CUSTOMER_ID=your_customer_id
ANCHOR_NGN_ACCOUNT_ID=your_ngn_account_id
ANCHOR_USD_ACCOUNT_ID=your_usd_account_id

SEED_USER_EMAIL=you+1@yourdomain.com
SEED_USER_2_EMAIL=you+2@yourdomain.com
```

### `client/.env`

Full file is in [`client/.env.example`](client/.env.example):

```env
VITE_API_URL=http://localhost:5000
VITE_DOJAH_KYC_URL=https://identity.dojah.io?widget_id=your_widget_id
```

## Verification and build checks

Backend (`cd backend`):

```bash
npm run typecheck
npm run lint
npm run build
npm run reconcile         # checks ledger balance drift, net-zero invariant, and node solvency
npm run verify:faucet     # tests /v1/faucet auth, per-token cooldowns, idempotency, and ledger records
npm run verify:ledger     # checks balances, transaction history, and reconciliation
npm run verify            # full suite against a running server (auth, kyc, deposits, transfers, ledger)
```

Frontend (`cd client`):

```bash
npm run generate-routes
npx tsc --noEmit
npm run lint
npm run build
```

## Known limitations and external dependencies

- **Testnet only**: All four assets (`CKB`, `sUSD`, `rUSD`, `cWBTC`) use CKB testnet scripts and carry no real value. The backend refuses to boot unless `FIBER_NETWORK=testnet` and the connected Fiber node matches the testnet genesis hash.
- **Simulated bank payouts**: Off-ramps call Anchor's sandbox (`api.sandbox.getanchor.co`). NGN and USD bank withdrawals simulate the real payout flow and do not move real fiat.
- **Custodial single-node architecture**: One Fiber node holds funds for all users, and the backend must run as a single instance (`pm2.config.cjs`) because CKB L1 transaction building is serialized in-process.
- **Testnet faucet vs on-chain liquidity**: The in-app faucet (`/v1/faucet/claim`) credits the server ledger (`Dr node_float / Cr user`) so testers can try transfers immediately without waiting for on-chain confirmations. If total faucet claims exceed what the operator's Fiber node and L1 hot wallet actually hold on testnet, `npm run reconcile` will report the shortfall as expected.
- **Testnet channel liquidity**: External Fiber deposits require inbound channel capacity, and external Fiber sends require outbound capacity on public testnet peers. Unfunded assets (for example `RUSD` or `cWBTC` without open channels) will reject external deposits/sends until channels are funded.
- **Offline Nearby Pay is mobile-only**: NFC HCE and BLE peripheral/central handoffs require the native Android or iOS Capacitor build. Web browsers cannot use offline Nearby Pay. Signed offline authorizations still need the receiving device to be online (or reconnect later) to settle on Pila's ledger.
- **Required external services**: Booting the backend requires a reachable PostgreSQL database and Fiber testnet node. Login requires Resend, KYC requires Dojah, bank payouts require Anchor sandbox, and live CKB/cWBTC USD prices come from CoinGecko's public API (the server falls back to cached prices if CoinGecko is unreachable).
- **Safari web session cookie limit**: On Safari/iOS web browsers, JavaScript-written cookies (`document.cookie`) are capped by WebKit at 7 days even when `JWT_TTL_SECONDS` is set to 30 days. Chrome, Firefox, and the Capacitor mobile apps honor the full TTL.
