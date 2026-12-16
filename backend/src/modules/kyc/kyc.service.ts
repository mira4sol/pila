import { randomBytes } from 'node:crypto';
import { config } from '../../config/index.js';
import { db, type Tx } from '../../db/client.js';
import {
  createKycVerification,
  findKycVerificationByReference,
  findLatestKycVerificationForUser,
  updateKycVerification,
  type KycVerification,
} from '../../repositories/kyc.repository.js';
import { findUserById, updateUserKycStatus } from '../../repositories/users.repository.js';
import {
  markWebhookEventProcessed,
  recordWebhookEvent,
} from '../../repositories/webhook-events.repository.js';
import type { User } from '../../db/schema.js';
import { conflict, unauthorized } from '../../utils/errors.js';
import { hmacSha256Hex, safeEqualHex, sha256Hex } from '../../utils/hash.js';
import { logger } from '../../utils/logger.js';

export const DOJAH_VERIFICATION_STATUSES = [
  'Ongoing',
  'Pending',
  'Completed',
  'Failed',
  'Abandoned',
] as const;
export type DojahVerificationStatus = (typeof DOJAH_VERIFICATION_STATUSES)[number];

export interface DojahWebhookPayload {
  reference_id: string;
  verification_status: DojahVerificationStatus;
  status?: unknown;
  data?: Record<string, unknown> | null | undefined;
}

export type VerificationRowStatus = 'pending' | 'ongoing' | 'verified' | 'failed' | 'abandoned';

export interface DojahOutcome {
  rowStatus: VerificationRowStatus;
  userStatus: Extract<User['kycStatus'], 'verified' | 'failed'> | null;
  summary: {
    verificationStatus: DojahVerificationStatus;
    status: boolean | null;
    steps: Record<string, boolean | null>;
  };
}

export interface KycSession {
  widgetId: string;
  referenceId: string;
}

export interface KycStatusView {
  kycStatus: User['kycStatus'];
  latestVerification: { referenceId: string; status: string; createdAt: Date; updatedAt: Date } | null;
}

const DOJAH = 'dojah';
const TERMINAL_ROW_STATUSES: ReadonlySet<string> = new Set(['verified', 'failed', 'abandoned']);

export const isAllowedWebhookIp = (ip: string | undefined, allowlist: readonly string[]): boolean => {
  if (allowlist.length === 0) return true;
  if (!ip) return false;
  const normalized = ip.startsWith('::ffff:') ? ip.slice('::ffff:'.length) : ip;
  return allowlist.includes(normalized);
};

/** x-dojah-signature = hex HMAC-SHA256 of the exact raw body, keyed with the webhook secret (not the API key). */
export const verifyDojahSignature = (
  rawBody: Buffer,
  signature: string | undefined,
  secret: string,
): boolean =>
  typeof signature === 'string' &&
  signature.length > 0 &&
  safeEqualHex(hmacSha256Hex(secret, rawBody), signature);

/** Each data.<step> carrying a `status` must be `true`; steps without a status wrapper carry no verdict. */
const extractStepStatuses = (data: DojahWebhookPayload['data']): Record<string, boolean | null> => {
  const steps: Record<string, boolean | null> = {};
  for (const [name, step] of Object.entries(data ?? {})) {
    if (step === null || typeof step !== 'object' || !('status' in step)) continue;
    steps[name] = typeof step.status === 'boolean' ? step.status : null;
  }
  return steps;
};

export const evaluateDojahOutcome = (payload: DojahWebhookPayload): DojahOutcome => {
  const steps = extractStepStatuses(payload.data);
  const summary = {
    verificationStatus: payload.verification_status,
    status: typeof payload.status === 'boolean' ? payload.status : null,
    steps,
  };
  switch (payload.verification_status) {
    case 'Ongoing':
      return { rowStatus: 'ongoing', userStatus: null, summary };
    case 'Pending':
      return { rowStatus: 'pending', userStatus: null, summary };
    case 'Abandoned':
      return { rowStatus: 'abandoned', userStatus: 'failed', summary };
    case 'Failed':
      return { rowStatus: 'failed', userStatus: 'failed', summary };
    case 'Completed': {
      const passed = payload.status === true && Object.values(steps).every((value) => value === true);
      return passed
        ? { rowStatus: 'verified', userStatus: 'verified', summary }
        : { rowStatus: 'failed', userStatus: 'failed', summary };
    }
  }
};

const newReferenceId = (): string => `kyc_${randomBytes(12).toString('hex')}`;

export const createKycSession = async (userId: string): Promise<KycSession> =>
  db.transaction(async (tx) => {
    const user = await findUserById(tx, userId);
    if (!user) throw unauthorized();
    if (user.kycStatus === 'verified') throw conflict('Identity already verified');
    const verification = await createKycVerification(tx, {
      userId,
      referenceId: newReferenceId(),
      status: 'pending',
    });
    await updateUserKycStatus(tx, userId, 'pending');
    return {
      widgetId: config.dojah.widgetId,
      referenceId: verification.referenceId,
    };
  });

export const getKycStatus = async (userId: string): Promise<KycStatusView> => {
  const user = await findUserById(db, userId);
  if (!user) throw unauthorized();
  const latest = await findLatestKycVerificationForUser(db, userId);
  return {
    kycStatus: user.kycStatus,
    latestVerification: latest
      ? {
          referenceId: latest.referenceId,
          status: latest.status,
          createdAt: latest.createdAt,
          updatedAt: latest.updatedAt,
        }
      : null,
  };
};

const nextUserStatus = (current: User['kycStatus'], outcome: DojahOutcome): User['kycStatus'] | null => {
  if (current === 'verified') return null;
  if (outcome.userStatus) return outcome.userStatus;
  return current === 'pending' ? null : 'pending';
};

const applyOutcome = async (tx: Tx, verification: KycVerification, outcome: DojahOutcome): Promise<void> => {
  if (TERMINAL_ROW_STATUSES.has(verification.status)) return;
  await updateKycVerification(tx, verification.id, {
    status: outcome.rowStatus,
    resultSummary: outcome.summary,
  });
  const user = await findUserById(tx, verification.userId);
  if (!user) return;
  const status = nextUserStatus(user.kycStatus, outcome);
  if (status) await updateUserKycStatus(tx, user.id, status);
};

/** Dedupe insert, processing and the processed mark share one transaction so a failed run can be retried. */
export const handleDojahWebhook = async (
  rawBody: Buffer,
  payload: DojahWebhookPayload,
): Promise<{ duplicate: boolean }> => {
  const eventId = sha256Hex(rawBody);
  return db.transaction(async (tx) => {
    if (!(await recordWebhookEvent(tx, DOJAH, eventId))) return { duplicate: true };
    const verification = await findKycVerificationByReference(tx, payload.reference_id);
    if (verification) {
      await applyOutcome(tx, verification, evaluateDojahOutcome(payload));
    } else {
      logger.warn(
        {
          provider: DOJAH,
          referenceId: payload.reference_id,
          verificationStatus: payload.verification_status,
        },
        'Dojah webhook for unknown reference',
      );
    }
    await markWebhookEventProcessed(tx, DOJAH, eventId);
    return { duplicate: false };
  });
};
