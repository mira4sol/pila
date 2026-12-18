import { sql } from 'drizzle-orm';
import {
  check,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/** u128-safe integer amount in an asset's smallest unit. numeric(39,0) holds any u128; JS side is bigint. */
export const amount = customType<{ data: bigint; driverData: string }>({
  dataType: () => 'numeric(39, 0)',
  toDriver: (value) => value.toString(),
  fromDriver: (value) => BigInt(value),
});

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const kycStatus = pgEnum('kyc_status', ['unverified', 'pending', 'verified', 'failed']);
export const userStatus = pgEnum('user_status', ['active', 'suspended']);
export const userRole = pgEnum('user_role', ['user', 'admin']);
export const accountType = pgEnum('account_type', [
  'user',
  'node_float',
  'pending_outbound',
  'fees',
  'treasury',
]);
export const entryDirection = pgEnum('entry_direction', ['debit', 'credit']);
export const ledgerTxType = pgEnum('ledger_tx_type', [
  'deposit',
  'faucet',
  'internal_transfer',
  'external_transfer_reserve',
  'external_transfer_settle',
  'external_transfer_reverse',
  'fee',
  'offramp_reserve',
  'offramp_settle',
  'offramp_reverse',
]);
export const invoiceStatus = pgEnum('invoice_status', ['open', 'paid', 'expired', 'cancelled']);
/** internal: ledger move between users; external: Fiber payment; onchain: CKB L1 transaction. */
export const transferKind = pgEnum('transfer_kind', ['internal', 'external', 'onchain']);
export const l1DepositStatus = pgEnum('l1_deposit_status', ['pending', 'credited']);
export const transferStatus = pgEnum('transfer_status', ['pending', 'succeeded', 'failed']);
export const idempotencyStatus = pgEnum('idempotency_status', ['in_progress', 'completed']);
export const recipientCountry = pgEnum('recipient_country', ['NG', 'US']);
export const bankAccountType = pgEnum('bank_account_type', ['checking', 'savings']);
export const accountHolderType = pgEnum('account_holder_type', ['individual', 'business']);
export const payoutRail = pgEnum('payout_rail', ['nip', 'ach', 'wire']);
export const offrampStatus = pgEnum('offramp_status', [
  'pending',
  'processing',
  'completed',
  'failed',
  'reversed',
]);

/** Asset and country/currency codes are validated in code against src/config; stored as plain text. */
export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    role: userRole('role').notNull().default('user'),
    country: text('country'),
    defaultCurrency: text('default_currency'),
    kycStatus: kycStatus('kyc_status').notNull().default('unverified'),
    status: userStatus('status').notNull().default('active'),
    ...timestamps,
  },
  (t) => [uniqueIndex('users_email_key').on(sql`lower(${t.email})`)],
);

export const otpCodes = pgTable(
  'otp_codes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    codeHash: text('code_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('otp_codes_email_created_idx').on(t.email, t.createdAt)],
);

export const kycVerifications = pgTable(
  'kyc_verifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    referenceId: text('reference_id').notNull(),
    status: text('status').notNull(),
    resultSummary: jsonb('result_summary').$type<Record<string, unknown>>(),
    ...timestamps,
  },
  (t) => [unique('kyc_verifications_reference_key').on(t.referenceId), index('kyc_user_idx').on(t.userId)],
);

export const webhookEvents = pgTable(
  'webhook_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    provider: text('provider').notNull(),
    eventId: text('event_id').notNull(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('webhook_events_provider_event_key').on(t.provider, t.eventId)],
);

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    key: text('key').notNull(),
    requestHash: text('request_hash').notNull(),
    status: idempotencyStatus('status').notNull().default('in_progress'),
    responseStatus: integer('response_status'),
    responseBody: jsonb('response_body'),
    ...timestamps,
  },
  (t) => [unique('idempotency_keys_user_key').on(t.userId, t.key)],
);

export const accounts = pgTable(
  'accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => users.id),
    type: accountType('type').notNull(),
    asset: text('asset').notNull(),
    /** Cached balance on the account's normal side; only ever changed by postLedgerTransaction. */
    balance: amount('balance')
      .notNull()
      .$default(() => 0n),
    ...timestamps,
  },
  (t) => [
    // Two partial indexes instead of UNIQUE NULLS NOT DISTINCT, which drizzle-kit push re-creates on every run.
    uniqueIndex('accounts_user_type_asset_key')
      .on(t.userId, t.type, t.asset)
      .where(sql`${t.userId} IS NOT NULL`),
    uniqueIndex('accounts_system_type_asset_key')
      .on(t.type, t.asset)
      .where(sql`${t.userId} IS NULL`),
    check('accounts_balance_non_negative', sql`${t.balance} >= 0`),
    check('accounts_owner_matches_type', sql`(${t.type} = 'user') = (${t.userId} IS NOT NULL)`),
  ],
);

export const ledgerTransactions = pgTable(
  'ledger_transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    type: ledgerTxType('type').notNull(),
    asset: text('asset').notNull(),
    referenceKey: text('reference_key').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('ledger_transactions_reference_key').on(t.referenceKey)],
);

export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ledgerTransactionId: uuid('ledger_transaction_id')
      .notNull()
      .references(() => ledgerTransactions.id),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id),
    asset: text('asset').notNull(),
    direction: entryDirection('direction').notNull(),
    amount: amount('amount').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('ledger_entries_amount_positive', sql`${t.amount} > 0`),
    index('ledger_entries_tx_idx').on(t.ledgerTransactionId),
    index('ledger_entries_account_idx').on(t.accountId, t.createdAt),
  ],
);

export const invoices = pgTable(
  'invoices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    asset: text('asset').notNull(),
    amount: amount('amount').notNull(),
    invoiceAddress: text('invoice_address').notNull(),
    paymentHash: text('payment_hash').notNull(),
    /** Random public id the frontend uses in its payment link (pila.cash/payment/<shortId>); null on older invoices. */
    shortId: text('short_id'),
    status: invoiceStatus('status').notNull().default('open'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    unique('invoices_payment_hash_key').on(t.paymentHash),
    uniqueIndex('invoices_short_id_key').on(t.shortId),
    check('invoices_amount_positive', sql`${t.amount} > 0`),
    index('invoices_open_idx')
      .on(t.status)
      .where(sql`${t.status} = 'open'`),
    index('invoices_user_idx').on(t.userId, t.createdAt),
  ],
);

export const transfers = pgTable(
  'transfers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: transferKind('kind').notNull(),
    senderUserId: uuid('sender_user_id')
      .notNull()
      .references(() => users.id),
    recipientUserId: uuid('recipient_user_id').references(() => users.id),
    /** External destination: the invoice string or the keysend target pubkey. */
    destination: text('destination'),
    asset: text('asset').notNull(),
    amount: amount('amount').notNull(),
    feeReserve: amount('fee_reserve')
      .notNull()
      .$default(() => 0n),
    fee: amount('fee')
      .notNull()
      .$default(() => 0n),
    status: transferStatus('status').notNull(),
    fiberPaymentHash: text('fiber_payment_hash'),
    /** Onchain transfers: hash of the L1 transaction, set together with chainTx before it is broadcast. */
    chainTxHash: text('chain_tx_hash'),
    /** Onchain transfers: the signed L1 transaction (molecule hex), kept so it can be rebroadcast. */
    chainTx: text('chain_tx'),
    failureReason: text('failure_reason'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('transfers_chain_tx_hash_key').on(t.chainTxHash),
    // One live payment per hash; a failed (refunded) attempt must not block a retry of the same invoice.
    uniqueIndex('transfers_active_payment_hash_key')
      .on(t.fiberPaymentHash)
      .where(sql`${t.status} <> 'failed'`),
    check('transfers_amount_positive', sql`${t.amount} > 0`),
    check(
      'transfers_kind_target',
      sql`(${t.kind} = 'internal' AND ${t.recipientUserId} IS NOT NULL AND ${t.recipientUserId} <> ${t.senderUserId})
        OR (${t.kind} IN ('external', 'onchain') AND ${t.destination} IS NOT NULL)`,
    ),
    index('transfers_pending_idx')
      .on(t.status)
      .where(sql`${t.status} = 'pending'`),
    index('transfers_sender_idx').on(t.senderUserId, t.createdAt),
    index('transfers_recipient_idx').on(t.recipientUserId, t.createdAt),
  ],
);

/**
 * One L1 deposit address per user. Its key is derived from L1_WALLET_SEED and the user id, so only
 * the public parts are stored.
 */
export const l1DepositAddresses = pgTable(
  'l1_deposit_addresses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    address: text('address').notNull(),
    /** Secp256k1/blake160 lock args (0x + 20 bytes): what deposits and transfers are matched on. */
    lockArgs: text('lock_args').notNull(),
    /** Last time the user opened their deposit address: scanned every tick for a while after. */
    watchedAt: timestamp('watched_at', { withTimezone: true }),
    /** Last completed scan; idle addresses are rescanned oldest first. */
    scannedAt: timestamp('scanned_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('l1_deposit_addresses_user_key').on(t.userId),
    unique('l1_deposit_addresses_lock_args_key').on(t.lockArgs),
    index('l1_deposit_addresses_watched_at_idx').on(t.watchedAt),
    index('l1_deposit_addresses_scanned_at_idx').on(t.scannedAt),
  ],
);

/**
 * A cell that arrived at a user's L1 deposit address. Pending until it has enough confirmations,
 * then credited once; afterwards swept to the hot wallet (sweepTxHash, then sweptAt when committed).
 */
export const l1Deposits = pgTable(
  'l1_deposits',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    asset: text('asset').notNull(),
    /** What the user is credited: shannons for CKB, UDT base units for a token. */
    amount: amount('amount').notNull(),
    /** The cell's CKB capacity, in shannons (for a UDT deposit, CKB the sender locked with the token). */
    capacity: amount('capacity').notNull(),
    txHash: text('tx_hash').notNull(),
    outputIndex: integer('output_index').notNull(),
    blockNumber: integer('block_number').notNull(),
    status: l1DepositStatus('status').notNull().default('pending'),
    creditedAt: timestamp('credited_at', { withTimezone: true }),
    sweepTxHash: text('sweep_tx_hash'),
    sweepSentAt: timestamp('sweep_sent_at', { withTimezone: true }),
    sweptAt: timestamp('swept_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    unique('l1_deposits_out_point_key').on(t.txHash, t.outputIndex),
    check('l1_deposits_amount_positive', sql`${t.amount} > 0`),
    check('l1_deposits_credited', sql`(${t.status} = 'credited') = (${t.creditedAt} IS NOT NULL)`),
    index('l1_deposits_user_idx').on(t.userId, t.createdAt),
    index('l1_deposits_unswept_idx')
      .on(t.status)
      .where(sql`${t.sweptAt} IS NULL`),
  ],
);

/**
 * Saved bank payout destinations. NG rows carry a bank code; US rows carry an ACH and/or wire
 * routing number (banks often publish different ones for each rail). Rows are soft-deleted so
 * future payouts can still point at the destination they were sent to.
 */
export const recipients = pgTable(
  'recipients',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    nickname: text('nickname').notNull(),
    /** lower(nickname), set by the repository. A column, not an expression index: drizzle-kit re-creates partial expression indexes on every push. */
    nicknameKey: text('nickname_key').notNull(),
    country: recipientCountry('country').notNull(),
    currency: text('currency').notNull(),
    accountHolderName: text('account_holder_name').notNull(),
    holderType: accountHolderType('holder_type').notNull().default('individual'),
    bankName: text('bank_name').notNull(),
    accountNumber: text('account_number').notNull(),
    bankCode: text('bank_code'),
    achRoutingNumber: text('ach_routing_number'),
    achAccountType: bankAccountType('ach_account_type'),
    wireRoutingNumber: text('wire_routing_number'),
    addressLine1: text('address_line1'),
    addressLine2: text('address_line2'),
    city: text('city'),
    state: text('state'),
    postalCode: text('postal_code'),
    /** Beneficiary email; Anchor requires one for US wires. */
    email: text('email'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('recipients_user_nickname_key')
      .on(t.userId, t.nicknameKey)
      .where(sql`${t.deletedAt} IS NULL`),
    index('recipients_user_idx').on(t.userId, t.createdAt),
    check(
      'recipients_currency_matches_country',
      sql`(${t.country} = 'NG' AND ${t.currency} = 'NGN') OR (${t.country} = 'US' AND ${t.currency} = 'USD')`,
    ),
    check(
      'recipients_ng_fields',
      sql`${t.country} <> 'NG' OR (${t.bankCode} IS NOT NULL AND ${t.achRoutingNumber} IS NULL AND ${t.wireRoutingNumber} IS NULL)`,
    ),
    check(
      'recipients_us_fields',
      sql`${t.country} <> 'US' OR (${t.bankCode} IS NULL AND (${t.achRoutingNumber} IS NOT NULL OR ${t.wireRoutingNumber} IS NOT NULL))`,
    ),
    check(
      'recipients_ach_account_type',
      sql`(${t.achRoutingNumber} IS NULL) = (${t.achAccountType} IS NULL)`,
    ),
    // Fedwire needs the beneficiary's address; ACH does not.
    check(
      'recipients_wire_address',
      sql`${t.wireRoutingNumber} IS NULL OR (${t.addressLine1} IS NOT NULL AND ${t.city} IS NOT NULL AND ${t.state} IS NOT NULL AND ${t.postalCode} IS NOT NULL)`,
    ),
  ],
);

/** One Anchor counterparty per recipient and rail (a US counterparty holds a single routing number). */
export const anchorCounterparties = pgTable(
  'anchor_counterparties',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    recipientId: uuid('recipient_id')
      .notNull()
      .references(() => recipients.id),
    rail: payoutRail('rail').notNull(),
    counterpartyId: text('counterparty_id').notNull(),
    counterpartyType: text('counterparty_type').notNull(),
    /** Name on the account as Anchor reports it (bank name enquiry for NG). */
    accountName: text('account_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('anchor_counterparties_recipient_rail_key').on(t.recipientId, t.rail)],
);

export interface OfframpDestination {
  nickname: string;
  country: 'NG' | 'US';
  accountName: string;
  accountNumber: string;
  bankName: string;
  bankCode: string | null;
  routingNumber: string | null;
  holderType: 'individual' | 'business';
}

/**
 * A user selling crypto for fiat paid to a saved recipient through Anchor. The crypto is reserved
 * in pending_outbound until Anchor reports the fiat payout final. Rates are integers scaled by 10^12.
 */
export const offramps = pgTable(
  'offramps',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    recipientId: uuid('recipient_id')
      .notNull()
      .references(() => recipients.id),
    asset: text('asset').notNull(),
    amount: amount('amount').notNull(),
    rail: payoutRail('rail').notNull(),
    fiatCurrency: text('fiat_currency').notNull(),
    /** Kobo or cents. */
    fiatAmount: amount('fiat_amount').notNull(),
    usdValueCents: amount('usd_value_cents').notNull(),
    assetUsdRate: amount('asset_usd_rate').notNull(),
    usdNgnRate: amount('usd_ngn_rate'),
    /** Snapshot of where the money went, kept even if the recipient is later deleted. */
    destination: jsonb('destination').$type<OfframpDestination>().notNull(),
    /** Our reference on the Anchor transfer; Anchor refuses a second transfer with the same one. */
    reference: text('reference').notNull(),
    anchorCounterpartyId: text('anchor_counterparty_id').notNull(),
    anchorTransferId: text('anchor_transfer_id'),
    providerStatus: text('provider_status'),
    status: offrampStatus('status').notNull().default('pending'),
    failureReason: text('failure_reason'),
    submitAttempts: integer('submit_attempts').notNull().default(0),
    lastAttemptAt: timestamp('last_attempt_at', { withTimezone: true }),
    lastCheckedAt: timestamp('last_checked_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    unique('offramps_reference_key').on(t.reference),
    unique('offramps_anchor_transfer_id_key').on(t.anchorTransferId),
    check('offramps_amount_positive', sql`${t.amount} > 0`),
    check('offramps_fiat_amount_positive', sql`${t.fiatAmount} > 0`),
    check(
      'offramps_rail_currency',
      sql`(${t.rail} = 'nip' AND ${t.fiatCurrency} = 'NGN' AND ${t.usdNgnRate} IS NOT NULL)
        OR (${t.rail} IN ('ach', 'wire') AND ${t.fiatCurrency} = 'USD')`,
    ),
    index('offramps_open_idx')
      .on(t.status)
      .where(sql`${t.status} IN ('pending', 'processing')`),
    index('offramps_user_idx').on(t.userId, t.createdAt),
  ],
);

export interface EcPublicKeyJwk {
  kty: 'EC';
  crv: 'P-256';
  x: string;
  y: string;
}

/**
 * Per-device ECDSA P-256 public keys enrolled by signed-in clients while online.
 * Used to verify offline-signed Nearby Pay authorizations relayed by an online receiver.
 */
export const userDeviceKeys = pgTable(
  'user_device_keys',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    publicKeyJwk: jsonb('public_key_jwk').$type<EcPublicKeyJwk>().notNull(),
    /** SHA-256 hex of canonical P-256 coordinates (x:y), unique per user for idempotent re-enrollment. */
    fingerprint: text('fingerprint').notNull(),
    label: text('label').notNull(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('user_device_keys_user_fingerprint_key').on(t.userId, t.fingerprint),
    index('user_device_keys_user_idx').on(t.userId),
  ],
);

/**
 * Single-use offline payment authorizations settled via Nearby Pay (Bluetooth / NFC).
 * The unique nonce guards against replay even across retries or race conditions.
 */
export const nearbyAuthorizations = pgTable(
  'nearby_authorizations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    nonce: text('nonce').notNull(),
    senderUserId: uuid('sender_user_id')
      .notNull()
      .references(() => users.id),
    deviceKeyId: uuid('device_key_id')
      .notNull()
      .references(() => userDeviceKeys.id),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id),
    transferId: uuid('transfer_id').references(() => transfers.id),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('nearby_authorizations_nonce_key').on(t.nonce),
    index('nearby_authorizations_sender_idx').on(t.senderUserId, t.createdAt),
  ],
);

/**
 * Testnet faucet claims credited directly on the server ledger.
 * Cooldown is enforced per (user_id, asset) so CKB and SUSD each have an independent 1-hour timer.
 */
export const faucetClaims = pgTable(
  'faucet_claims',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    asset: text('asset').notNull(),
    amount: amount('amount').notNull(),
    ledgerTransactionId: uuid('ledger_transaction_id')
      .notNull()
      .references(() => ledgerTransactions.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('faucet_claims_ledger_tx_key').on(t.ledgerTransactionId),
    check('faucet_claims_amount_positive', sql`${t.amount} > 0`),
    index('faucet_claims_user_asset_created_idx').on(t.userId, t.asset, t.createdAt),
    index('faucet_claims_user_created_idx').on(t.userId, t.createdAt),
  ],
);

export type User = typeof users.$inferSelect;
export type UserRole = (typeof userRole.enumValues)[number];
export type Account = typeof accounts.$inferSelect;
export type LedgerTransaction = typeof ledgerTransactions.$inferSelect;
export type LedgerEntry = typeof ledgerEntries.$inferSelect;
export type Invoice = typeof invoices.$inferSelect;
export type Transfer = typeof transfers.$inferSelect;
export type L1DepositAddress = typeof l1DepositAddresses.$inferSelect;
export type L1Deposit = typeof l1Deposits.$inferSelect;
export type Recipient = typeof recipients.$inferSelect;
export type NewRecipient = typeof recipients.$inferInsert;
export type BankAccountType = (typeof bankAccountType.enumValues)[number];
export type AccountHolderType = (typeof accountHolderType.enumValues)[number];
export type PayoutRailType = (typeof payoutRail.enumValues)[number];
export type Offramp = typeof offramps.$inferSelect;
export type NewOfframp = typeof offramps.$inferInsert;
export type AnchorCounterpartyRow = typeof anchorCounterparties.$inferSelect;
export type UserDeviceKey = typeof userDeviceKeys.$inferSelect;
export type NewUserDeviceKey = typeof userDeviceKeys.$inferInsert;
export type NearbyAuthorization = typeof nearbyAuthorizations.$inferSelect;
export type NewNearbyAuthorization = typeof nearbyAuthorizations.$inferInsert;
export type FaucetClaim = typeof faucetClaims.$inferSelect;
export type NewFaucetClaim = typeof faucetClaims.$inferInsert;
export type AccountType = (typeof accountType.enumValues)[number];
export type LedgerTxType = (typeof ledgerTxType.enumValues)[number];
export type EntryDirection = (typeof entryDirection.enumValues)[number];
