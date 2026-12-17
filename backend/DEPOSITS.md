# How deposits work

Users can add money to Pila in two ways:

1. **Fiber invoice.** The user picks an asset and an amount, we create a Fiber invoice, and someone pays it over the Fiber network.
2. **Nervos address (L1).** Every user has their own address on the Nervos testnet. They can send any amount of a supported asset to it from any Nervos wallet.

Both end the same way: a `deposit` ledger transaction that moves the amount from `node_float` to the user's account. Each one has a unique reference key, so the same payment can never be credited twice.

This file explains both flows and spends most of its time on the deposit addresses, since that part is newer and has more moving pieces.

## Fiber invoices

### Creating the invoice

`POST /v1/deposits` with an asset and an amount. The code is in `src/modules/deposits/deposits.service.ts`.

1. We check that the node can actually receive that amount (`assertReceivable`). A Fiber payment has to fit in the remote side of one of our channels. If there's no room, the payer's wallet would fail and nothing would reach us, so we refuse up front with `LIQUIDITY_UNAVAILABLE`. `DEPOSIT_INBOUND_CHECK` controls this check (`public`, `any` or `off`).
2. We ask our Fiber node for a new invoice (`new_invoice`). It expires after `FIBER_INVOICE_EXPIRY_SECONDS`, one hour by default.
3. We save it in `invoices` with the user id, asset, amount, payment hash, a short id for the payment link, and status `open`.
4. The user gets the invoice string and a QR code. They can pay it themselves or share it as a payment link (`/payment/<shortId>`).

### Knowing when it's paid

The Fiber node doesn't call us when an invoice is paid. Instead, the settlement worker (`src/workers/settlement.worker.ts`) runs every `WORKER_POLL_INTERVAL_MS` (3 seconds) and does this for each open invoice:

- Calls `get_invoice` with the payment hash.
- **Paid:** credits the user with reference key `deposit:<payment_hash>`, marks the invoice paid and sends the email.
- **Expired or Cancelled:** marks the invoice closed. Nothing is credited.
- **Still Open:** checks again on the next run.

The invoice belongs to the user who created it, so we always know whose deposit it is. The payer can be anyone.

## Nervos address deposits (L1)

### The short version

- Each user gets **one** address and keeps it. We don't make a new address per deposit.
- The address comes from a private key that the server derives from a secret seed and the user's id.
- A worker checks the addresses for new cells, credits the user after a few confirmations, then moves the funds into Pila's hot wallet.
- Anything that lands on a user's address belongs to that user. Who sent it doesn't matter.

### Why one address per user

Nervos transactions have no memo or tag field like some chains do, so we can't ask users to "add your user id to the transfer". The receiving address is the only reliable way to tell deposits apart, so every user gets their own.

### Where the keys come from

The code is in `src/ckb/wallet.ts`.

All L1 keys come from one secret, `L1_WALLET_SEED` (32 bytes of hex). For each key we take

```
HMAC-SHA256(L1_WALLET_SEED, "pila/l1/<label>/<counter>")
```

and use the result as a secp256k1 private key. If it ever falls outside the valid key range (very unlikely) we bump the counter and try again.

| Key | Label | Used for |
| --- | --- | --- |
| User deposit key | `deposit/<userId>` | Receiving that user's deposits |
| Hot wallet key | `hot` | Holding swept funds and paying out L1 withdrawals |

What this means in practice:

- **We never store private keys.** Given the seed and a user id, the server can derive the same key again whenever it needs to sign.
- **Back up the seed.** If it's lost, funds still sitting on deposit addresses (not yet swept) can't be moved.
- **Never change the seed once it's in use.** A new seed means new addresses for everyone, and the old ones would no longer be watched.
- **Keep it secret.** Anyone with the seed can spend from every deposit address and from the hot wallet.
- If `L1_WALLET_SEED` is empty, L1 is turned off and the L1 endpoints answer `503 SERVICE_UNAVAILABLE`.

Our Fiber node has its own wallet and its own address. L1 deposits and withdrawals never touch it.

### Creating a user's address

This happens on `GET /v1/deposits/l1/address` (`getDepositAddress` in `src/modules/l1/l1.service.ts`).

1. If the user already has a row in `l1_deposit_addresses`, we return it.
2. If not, we derive their key, build the standard secp256k1 lock from it and turn that into a testnet address (`ckt1...`).
3. We save `user_id`, `address` and `lock_args`. Both `user_id` and `lock_args` are unique, so a user can only ever have one address, and two requests at the same moment still end up with one row.
4. Either way, we set `watched_at` to now. More on that below.

Creating an address costs nothing and doesn't touch the chain. On Nervos an address is just an encoded lock script, so it exists as soon as we compute it and can receive funds right away.

### Watching for deposits

The L1 worker (`src/workers/l1.worker.ts`) runs every `L1_POLL_INTERVAL_MS` (15 seconds by default). On each run it calls `scanL1Deposits`, which picks some addresses and asks our CKB RPC (`CKB_RPC_URL`) for the live cells locked to each one (`get_cells`). We use the RPC's indexer for this, not the Fiber node.

Scanning every address on every run would mean one RPC call per user every 15 seconds, which stops working once there are a lot of users. So addresses are split into two groups.

**Hot addresses** are scanned on every run. An address is hot if:

- the user opened their deposit address in the last `L1_WATCH_WINDOW_MS` (30 minutes), or
- it has a deposit that is still waiting for confirmations, or is credited but not swept yet.

**Idle addresses** are everyone else. They're scanned every `L1_IDLE_SCAN_INTERVAL_MS` (10 minutes), oldest `scanned_at` first, with at most `L1_IDLE_SCAN_BATCH` (50) per run.

A few things to know:

- Every call to `GET /v1/deposits/l1/address` resets the 30 minute window. The app makes that call each time the deposit screen opens, and again every 10 minutes while it stays open.
- An idle address is never ignored. A deposit sent to it is still found, just within about 10 minutes instead of about 15 seconds.
- Once a deposit shows up, the address stays hot until that deposit is credited and swept, even if the user has closed the app.
- 50 idle addresses per 15 second run is about 2,000 users within the 10 minute target. With more users than that, the idle cycle gets slower and the log shows `L1 idle scan backlog`. At that point it's time to scan blocks instead of addresses (see the end of this file).

`watched_at` and `scanned_at` live on `l1_deposit_addresses`.

### From a new cell to a credited balance

For each live cell on a user's address (`scanAddress`):

1. **Check what it is.**
   - A plain cell (no type script, empty data) is a CKB deposit. The amount is the cell's full capacity.
   - A cell with a supported UDT type script (sUSD, rUSD, cWBTC) is a token deposit. The amount comes from the cell data. The CKB the sender had to lock in the cell to hold the token goes to Pila, not the user.
   - Anything else is ignored.
2. **Record it** in `l1_deposits` as `pending`. The pair `(tx_hash, output_index)` is unique, so seeing the same cell on every run doesn't create duplicates.
3. **Wait for confirmations.** Once the cell's block is `L1_CONFIRMATIONS` deep (6 by default), we credit the user with reference key `l1deposit:<tx_hash>:<output_index>`. The status moves to `credited` in the same database transaction, and the user gets an email.
4. **Sweep.** Credited cells are moved from the user's address into the hot wallet, signed with the user's derived key. We save the sweep tx hash before broadcasting, so a crash in the middle can't cause a second sweep of the same cells. If the sweep is rejected or never lands, the hash is cleared and the cells are swept again on a later run. Pila pays the network fee for the sweep.

After the sweep the user's address is empty again and ready for the next deposit.

### Minimum amounts

Every cell on Nervos has to hold enough CKB to pay for its own storage, 1 CKB per byte. For a standard address that's 61 CKB, so a plain CKB deposit has to be at least 61 CKB. A smaller transfer is rejected by the network itself, before it ever reaches us.

### Withdrawals, briefly

L1 withdrawals are paid from the hot wallet, which fills up from swept deposits. It can also be topped up with `npm run l1:wallet -- --fund-hot=<amount>`. If a user sends to another Pila user's deposit address, we notice and move the money inside the ledger instead, so nothing goes on chain and there's no fee.

## Tables

| Table | What it holds |
| --- | --- |
| `invoices` | Fiber deposit invoices: asset, amount, payment hash, status, expiry |
| `l1_deposit_addresses` | One row per user: address, lock args, `watched_at`, `scanned_at` |
| `l1_deposits` | One row per cell received: amount, tx hash, block, status, sweep progress |

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `FIBER_INVOICE_EXPIRY_SECONDS` | 3600 | How long a Fiber deposit invoice stays payable |
| `WORKER_POLL_INTERVAL_MS` | 3000 | How often open invoices are checked |
| `DEPOSIT_INBOUND_CHECK` | public | Whether to refuse invoices the node can't receive |
| `L1_WALLET_SEED` | empty | Seed for all L1 keys. Empty turns L1 off |
| `L1_CONFIRMATIONS` | 6 | Blocks before an L1 deposit is credited |
| `L1_POLL_INTERVAL_MS` | 15000 | How often the L1 worker runs |
| `L1_WATCH_WINDOW_MS` | 1800000 | How long an address stays hot after the user opens it |
| `L1_IDLE_SCAN_INTERVAL_MS` | 600000 | How often an idle address is rescanned |
| `L1_IDLE_SCAN_BATCH` | 50 | Most idle addresses scanned per run |

## Trying it locally

```
npm run l1:wallet                        # hot wallet address and balances
npm run l1:wallet -- --new-payer         # create a test wallet to send from (fund it from the faucet)
npm run l1:deposit -- --amount=200 --user=1
npm run l1:withdraw -- --amount=100 --user=1
npm run verify:l1                        # full end to end check on testnet
```

## Known limits and next steps

- **Privacy.** Each user keeps the same address, so anyone looking at the chain can link all of one user's deposits. Giving users fresh addresses would need a new key label per address (for example `deposit/<userId>/<n>`) and a table that maps every address to its user.
- **Scaling.** Scanning by address still costs at least one RPC call per address. The long term fix is to read each new block once and check its outputs against the set of all our lock args. The cost then depends on chain activity, not on how many users we have. Running our own CKB node with the indexer would remove the public RPC's rate limits too.
- **Seed storage.** Before mainnet, the seed should live in a proper secret store, not in a plain `.env` file.
