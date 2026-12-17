import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

loadDotenv({ path: new URL('../../../.env', import.meta.url), quiet: true });

const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

const envSchema = z.object({
  API_BASE_URL: z.url(),
  DOJAH_WEBHOOK_SECRET: z.string().min(1),
  DOJAH_WEBHOOK_IP_ALLOWLIST: optional(z.string()),
  SEED_USER_EMAIL: z.email(),
  SEED_USER_2_EMAIL: z.email(),
  VERIFY_UNVERIFIED_EMAIL: optional(z.email()),
  PAYER_FIBER_RPC_URL: optional(z.url()),
  VERIFY_DEPOSIT_TIMEOUT_SECONDS: z.coerce.number().int().positive().default(600),
  WORKER_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(3000),
  /** Set to test the signed Anchor webhook; must match the server's value. */
  ANCHOR_WEBHOOK_SECRET: optional(z.string()),
  CKB_RPC_URL: z.url().default('https://testnet.ckbapp.dev/'),
  /** Funded testnet key that plays an outside wallet in the L1 scripts; else .local/l1-test-payer.key. */
  L1_TEST_PAYER_PRIVATE_KEY: optional(z.string().regex(/^(0x)?[0-9a-fA-F]{64}$/)),
  /** Waits for L1 confirmations: blocks are ~10 s apart, so 3 confirmations plus sweeps take minutes. */
  VERIFY_L1_TIMEOUT_SECONDS: z.coerce.number().int().positive().default(900),
  VERIFY_OFFRAMP_TIMEOUT_SECONDS: z.coerce.number().int().positive().default(240),
});

export type VerifyEnv = z.infer<typeof envSchema>;

let cached: VerifyEnv | undefined;

export const env = (): VerifyEnv => {
  if (cached) return cached;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    console.error('Invalid verify-script environment:\n' + z.prettifyError(parsed.error));
    process.exit(1);
  }
  cached = { ...parsed.data, API_BASE_URL: parsed.data.API_BASE_URL.replace(/\/+$/, '') };
  return cached;
};
