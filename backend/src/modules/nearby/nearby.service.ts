import type { AssetSymbol } from '../../config/assets.js';
import { db } from '../../db/client.js';
import type { UserDeviceKey } from '../../db/schema.js';
import {
  findInvoiceByPaymentHash,
  lockInvoiceForUpdate,
  markInvoicePaid,
} from '../../repositories/invoices.repository.js';
import {
  attachNearbyAuthorizationTransfer,
  findActiveDeviceKeyById,
  insertNearbyAuthorization,
  listActiveDeviceKeys,
  revokeDeviceKey as repoRevokeDeviceKey,
  touchDeviceKeyUsed,
  upsertDeviceKey,
} from '../../repositories/nearby.repository.js';
import { insertTransfer, type TransferRecord } from '../../repositories/transfers.repository.js';
import { findUserById } from '../../repositories/users.repository.js';
import {
  badRequest,
  conflict,
  insufficientFunds,
  invalidDestination,
  isUniqueViolation,
  notFound,
  unauthorized,
} from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import { toBaseUnits, toDisplay } from '../../utils/money.js';
import { getUserBalances } from '../ledger/ledger.service.js';
import { notifyDepositConfirmed } from '../notifications/notifications.service.js';
import { cancelOnNode, postInternalMove } from '../transfers/transfers.service.js';
import {
  signNearbyReceiptProof,
  validateAndFingerprintP256Jwk,
  verifyNearbyAuthSignature,
} from './nearby.crypto.js';
import type { RegisterDeviceKeyInput, SettleNearbyInput } from './nearby.schemas.js';

/** Maximum lifetime allowed on an offline-signed nearby authorization (10 minutes). */
const MAX_AUTH_TTL_SECONDS = 600;
/** Tolerate modest offline device clock skew (2 minutes). */
const MAX_CLOCK_SKEW_SECONDS = 120;

export interface NearbySettlementReceipt {
  v: 1;
  t: 'rcpt';
  ok: true;
  txId: string;
  h: string;
  a: AssetSymbol;
  m: string;
  paidAt: number;
  proof: string;
}

export interface NearbySettlementResult {
  transfer: TransferRecord;
  senderEmail: string;
  receipt: NearbySettlementReceipt;
}

export const registerDeviceKey = async (
  userId: string,
  input: RegisterDeviceKeyInput,
): Promise<UserDeviceKey> => {
  const fingerprint = validateAndFingerprintP256Jwk(input.publicKeyJwk);
  const key = await upsertDeviceKey(db, {
    userId,
    publicKeyJwk: input.publicKeyJwk,
    fingerprint,
    label: input.label,
  });
  logger.info({ userId, deviceKeyId: key.id, label: key.label }, 'Nearby device key registered');
  return key;
};

export const getUserDeviceKeys = async (userId: string): Promise<UserDeviceKey[]> =>
  listActiveDeviceKeys(db, userId);

export const revokeUserDeviceKey = async (userId: string, keyId: string): Promise<void> => {
  const revoked = await repoRevokeDeviceKey(db, userId, keyId);
  if (!revoked) throw notFound('Device key not found');
  logger.info({ userId, deviceKeyId: keyId }, 'Nearby device key revoked');
};

const normalizePaymentHash = (hash: string): string => {
  const lower = hash.toLowerCase();
  return lower.startsWith('0x') ? lower : `0x${lower}`;
};

/**
 * Verifies an offline-signed payment authorization relayed by the online receiver, cancels the
 * open Fiber deposit invoice on the node under a row lock, and settles the transfer atomically
 * inside Pila's double-entry ledger with zero fee.
 */
export const settleNearbyAuthorization = async (
  receiverUserId: string,
  auth: SettleNearbyInput,
): Promise<NearbySettlementResult> => {
  const nowSec = Math.floor(Date.now() / 1000);
  if (auth.exp <= nowSec) {
    throw invalidDestination('Nearby payment authorization has expired. Ask the payer to confirm again.');
  }
  if (auth.iat > nowSec + MAX_CLOCK_SKEW_SECONDS) {
    throw badRequest('Authorization timestamp is too far in the future');
  }
  if (auth.exp <= auth.iat || auth.exp - auth.iat > MAX_AUTH_TTL_SECONDS) {
    throw badRequest('Invalid authorization validity window');
  }

  const deviceKey = await findActiveDeviceKeyById(db, auth.k);
  if (!deviceKey || deviceKey.userId !== auth.u) {
    throw unauthorized('Payer device key is not recognized or has been revoked');
  }

  const validSig = verifyNearbyAuthSignature(deviceKey.publicKeyJwk, auth, auth.s);
  if (!validSig) {
    throw unauthorized('Invalid nearby payment signature');
  }

  const [sender, receiver] = await Promise.all([
    findUserById(db, auth.u),
    findUserById(db, receiverUserId),
  ]);
  if (!sender || sender.status !== 'active') {
    throw invalidDestination('Payer account is not active');
  }
  if (!receiver || receiver.status !== 'active') {
    throw invalidDestination('Receiver account is not active');
  }
  if (sender.id === receiver.id) {
    throw invalidDestination('You cannot pay your own invoice');
  }
  if (receiver.email.toLowerCase() !== auth.r.toLowerCase()) {
    throw invalidDestination('Authorization was signed for a different recipient');
  }

  const paymentHash = normalizePaymentHash(auth.h);
  const deposit = await findInvoiceByPaymentHash(db, paymentHash);
  if (!deposit || deposit.userId !== receiverUserId) {
    throw notFound('Deposit invoice not found for this account');
  }
  if (deposit.status === 'paid') {
    throw invalidDestination('This invoice has already been paid');
  }
  if (deposit.status !== 'open') {
    throw invalidDestination('This invoice can no longer be paid');
  }
  if (deposit.expiresAt.getTime() <= Date.now()) {
    throw invalidDestination('Invoice has expired');
  }
  if (deposit.asset !== auth.a) {
    throw invalidDestination(`Authorization asset (${auth.a}) does not match invoice asset (${deposit.asset})`);
  }

  const authorizedBaseUnits = toBaseUnits(auth.m, auth.a);
  if (authorizedBaseUnits !== deposit.amount) {
    throw invalidDestination('Authorization amount does not match the invoice amount');
  }

  // Pre-check sender balance before cancelling the Fiber invoice on the node.
  const balance = (await getUserBalances(db, sender.id)).find((b) => b.asset === deposit.asset)?.balance ?? 0n;
  if (balance < deposit.amount) {
    throw insufficientFunds();
  }

  let transfer: TransferRecord;
  try {
    transfer = await db.transaction(async (tx) => {
      const authRow = await insertNearbyAuthorization(tx, {
        nonce: auth.n,
        senderUserId: sender.id,
        deviceKeyId: deviceKey.id,
        invoiceId: deposit.id,
        issuedAt: new Date(auth.iat * 1000),
        expiresAt: new Date(auth.exp * 1000),
      });

      const locked = await lockInvoiceForUpdate(tx, deposit.id);
      if (locked?.status !== 'open') {
        throw conflict('This invoice is no longer open');
      }

      await cancelOnNode(locked.paymentHash);

      if (!(await markInvoicePaid(tx, locked.id))) {
        throw conflict('This invoice is no longer open');
      }

      const created = await insertTransfer(tx, {
        kind: 'internal',
        senderUserId: sender.id,
        recipientUserId: locked.userId,
        destination: locked.invoiceAddress,
        asset: locked.asset,
        amount: locked.amount,
        status: 'succeeded',
        fiberPaymentHash: locked.paymentHash,
      });

      await postInternalMove(tx, created, {
        invoiceId: locked.id,
        nearbyNonce: auth.n,
        deviceKeyId: deviceKey.id,
      });

      await attachNearbyAuthorizationTransfer(tx, authRow.id, created.id);
      await touchDeviceKeyUsed(tx, deviceKey.id);
      return created;
    });
  } catch (err) {
    if (isUniqueViolation(err, 'nearby_authorizations_nonce_key')) {
      throw conflict('This nearby payment authorization has already been used');
    }
    if (isUniqueViolation(err)) {
      throw conflict('This invoice is already being paid');
    }
    throw err;
  }

  logger.info(
    {
      transferId: transfer.id,
      invoiceId: deposit.id,
      paymentHash: deposit.paymentHash,
      deviceKeyId: deviceKey.id,
    },
    'Nearby offline payment settled',
  );

  void notifyDepositConfirmed({ ...deposit, status: 'paid', paidAt: transfer.createdAt });

  const paidAt = Math.floor(transfer.createdAt.getTime() / 1000);
  const displayAmount = toDisplay(transfer.amount, transfer.asset);
  const receipt: NearbySettlementReceipt = {
    v: 1,
    t: 'rcpt',
    ok: true,
    txId: transfer.id,
    h: deposit.paymentHash,
    a: transfer.asset,
    m: displayAmount,
    paidAt,
    proof: signNearbyReceiptProof({
      txId: transfer.id,
      h: deposit.paymentHash,
      a: transfer.asset,
      m: displayAmount,
      paidAt,
    }),
  };

  return { transfer, senderEmail: sender.email, receipt };
};
