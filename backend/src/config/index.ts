import 'dotenv/config';
import { z } from 'zod';

const csv = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  );

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  TRUST_PROXY: z.stringbool().default(false),
  /** Browser origins allowed to call the API (the web client), comma separated. Empty: no CORS headers. */
  CORS_ORIGINS: csv,

  DATABASE_URL: z.url(),

  JWT_SECRET: z.string().min(32),
  JWT_TTL_SECONDS: z.coerce.number().int().positive().default(3600),

  OTP_TTL_SECONDS: z.coerce.number().int().positive().default(300),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),

  RESEND_API_KEY: z.string().min(1),
  EMAIL_FROM: z.string().min(3),

  FIBER_RPC_URL: z.url(),
  FIBER_NETWORK: z.literal('testnet'),
  FIBER_MAX_FEE_RATE_PER_THOUSAND: z.coerce.number().int().min(1).max(1000).default(5),
  FIBER_INVOICE_EXPIRY_SECONDS: z.coerce.number().int().positive().default(3600),
  FIBER_PAYMENT_TIMEOUT_SECONDS: z.coerce.number().int().positive().default(60),
  WORKER_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(3000),
  /** CKB node RPC with the indexer module, for reading the Fiber node's on-chain (L1) balance. */
  CKB_RPC_URL: z.url().default('https://testnet.ckbapp.dev/'),
  /**
   * Seed (32 bytes hex) for Pila's L1 keys: each user's deposit address and the hot wallet that
   * pays L1 withdrawals are derived from it. Unset: L1 deposits and withdrawals are off.
   */
  L1_WALLET_SEED: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z
      .string()
      .regex(/^(0x)?[0-9a-fA-F]{64}$/, 'L1_WALLET_SEED must be 32 bytes of hex')
      .optional(),
  ),
  /** Blocks on top of an L1 deposit (or withdrawal) before it counts as final. */
  L1_CONFIRMATIONS: z.coerce.number().int().min(1).default(6),
  L1_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(15_000),
  /** How long after the user last opened their deposit address it is scanned on every poll. */
  L1_WATCH_WINDOW_MS: z.coerce.number().int().positive().default(30 * 60_000),
  /** Addresses nobody is watching are rescanned at most this often... */
  L1_IDLE_SCAN_INTERVAL_MS: z.coerce.number().int().positive().default(10 * 60_000),
  /** ...and at most this many of them per poll, so the RPC load stays flat as users grow. */
  L1_IDLE_SCAN_BATCH: z.coerce.number().int().positive().default(50),
  /** Keeps a funded public channel open per asset (see config/liquidity.ts). */
  CHANNEL_KEEPER_ENABLED: z.stringbool().default(true),
  CHANNEL_KEEPER_INTERVAL_MS: z.coerce.number().int().positive().default(60_000),
  /** Fall back to peers found in the network graph when the preferred ones fail. */
  CHANNEL_PEER_DISCOVERY: z.stringbool().default(true),
  /**
   * Refuse deposit invoices the node cannot receive in one payment: 'public' counts only public
   * channels (what outside payers can use), 'any' also private ones (local payer-node testing), 'off'.
   */
  DEPOSIT_INBOUND_CHECK: z.enum(['public', 'any', 'off']).default('public'),
  /** Node pubkeys the keeper must never open channels with, comma separated. */
  CHANNEL_PEER_BLOCKLIST: csv,
  PRICE_API_URL: z.url().default('https://api.coingecko.com/api/v3'),
  PRICE_CACHE_SECONDS: z.coerce.number().int().positive().default(60),

  DOJAH_WIDGET_ID: z.string().min(1),
  DOJAH_WEBHOOK_SECRET: z.string().min(1),
  DOJAH_WEBHOOK_IP_ALLOWLIST: csv,

  ANCHOR_API_KEY: z.string().min(1),
  ANCHOR_BASE_URL: z.url().default('https://api.sandbox.getanchor.co'),
  /** Our Anchor business customer; US counterparties must be attached to it. */
  ANCHOR_CUSTOMER_ID: z.string().min(1),
  /** Anchor deposit accounts that fund payouts, one per fiat currency. */
  ANCHOR_NGN_ACCOUNT_ID: z.string().min(1),
  ANCHOR_USD_ACCOUNT_ID: z.string().min(1),
  /** Unset until a webhook URL is registered with Anchor; the webhook endpoint then rejects everything. */
  ANCHOR_WEBHOOK_SECRET: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(16).optional(),
  ),
  ANCHOR_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(10_000),

  OFFRAMP_MIN_USD: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, 'OFFRAMP_MIN_USD must be a dollar amount')
    .default('1'),
  /** How long a payout whose submit outcome is unknown waits before the worker checks and retries it. */
  OFFRAMP_SUBMIT_RETRY_SECONDS: z.coerce.number().int().positive().default(60),
  OFFRAMP_MAX_SUBMIT_ATTEMPTS: z.coerce.number().int().positive().default(5),

  SEED_USER_EMAIL: z.email(),
  SEED_USER_2_EMAIL: z.email(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:\n' + z.prettifyError(parsed.error));
  process.exit(1);
}

const env = parsed.data;

export const config = {
  env: env.NODE_ENV,
  isProduction: env.NODE_ENV === 'production',
  port: env.PORT,
  logLevel: env.LOG_LEVEL,
  trustProxy: env.TRUST_PROXY,
  corsOrigins: env.CORS_ORIGINS.map((origin) => origin.replace(/\/+$/, '')),
  databaseUrl: env.DATABASE_URL,
  jwt: { secret: env.JWT_SECRET, ttlSeconds: env.JWT_TTL_SECONDS },
  otp: { ttlSeconds: env.OTP_TTL_SECONDS, maxAttempts: env.OTP_MAX_ATTEMPTS },
  email: { resendApiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM },
  fiber: {
    rpcUrl: env.FIBER_RPC_URL,
    network: env.FIBER_NETWORK,
    maxFeeRatePerThousand: env.FIBER_MAX_FEE_RATE_PER_THOUSAND,
    invoiceExpirySeconds: env.FIBER_INVOICE_EXPIRY_SECONDS,
    paymentTimeoutSeconds: env.FIBER_PAYMENT_TIMEOUT_SECONDS,
  },
  worker: { pollIntervalMs: env.WORKER_POLL_INTERVAL_MS },
  ckb: { rpcUrl: env.CKB_RPC_URL },
  l1: {
    seed: env.L1_WALLET_SEED ? env.L1_WALLET_SEED.replace(/^0x/i, '').toLowerCase() : null,
    confirmations: env.L1_CONFIRMATIONS,
    pollIntervalMs: env.L1_POLL_INTERVAL_MS,
    watchWindowMs: env.L1_WATCH_WINDOW_MS,
    idleScanIntervalMs: env.L1_IDLE_SCAN_INTERVAL_MS,
    idleScanBatch: env.L1_IDLE_SCAN_BATCH,
  },
  deposits: { inboundCheck: env.DEPOSIT_INBOUND_CHECK },
  channelKeeper: {
    enabled: env.CHANNEL_KEEPER_ENABLED,
    intervalMs: env.CHANNEL_KEEPER_INTERVAL_MS,
    discovery: env.CHANNEL_PEER_DISCOVERY,
    blocklist: new Set(env.CHANNEL_PEER_BLOCKLIST.map((pubkey) => pubkey.replace(/^0x/i, '').toLowerCase())),
  },
  prices: { apiUrl: env.PRICE_API_URL.replace(/\/+$/, ''), cacheSeconds: env.PRICE_CACHE_SECONDS },
  dojah: {
    widgetId: env.DOJAH_WIDGET_ID,
    webhookSecret: env.DOJAH_WEBHOOK_SECRET,
    webhookIpAllowlist: env.DOJAH_WEBHOOK_IP_ALLOWLIST,
  },
  anchor: {
    apiKey: env.ANCHOR_API_KEY,
    baseUrl: env.ANCHOR_BASE_URL.replace(/\/+$/, ''),
    customerId: env.ANCHOR_CUSTOMER_ID,
    sourceAccounts: { NGN: env.ANCHOR_NGN_ACCOUNT_ID, USD: env.ANCHOR_USD_ACCOUNT_ID },
    webhookSecret: env.ANCHOR_WEBHOOK_SECRET,
    pollIntervalMs: env.ANCHOR_POLL_INTERVAL_MS,
  },
  offramp: {
    minUsd: env.OFFRAMP_MIN_USD,
    submitRetrySeconds: env.OFFRAMP_SUBMIT_RETRY_SECONDS,
    maxSubmitAttempts: env.OFFRAMP_MAX_SUBMIT_ATTEMPTS,
  },
  seed: { userEmails: [env.SEED_USER_EMAIL, env.SEED_USER_2_EMAIL] as const },
} as const;

export type AppConfig = typeof config;
