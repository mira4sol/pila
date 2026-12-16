import { randomUUID } from 'node:crypto';
import {
  createNgCounterparty,
  createUsCounterparty,
  findTransferByReference,
  initiateTransfer,
  isAnchorError,
  isDuplicateReference,
  verifyTransfer,
  type AnchorCounterparty,
  type AnchorTransfer,
} from '../../anchor/client.js';
import { getAsset, type AssetSymbol } from '../../config/assets.js';
import { config } from '../../config/index.js';
import { db, type Tx } from '../../db/client.js';
import type { OfframpDestination, PayoutRailType, Recipient } from '../../db/schema.js';
import {
  findAnchorCounterparty,
  saveAnchorCounterparty,
} from '../../repositories/anchor-counterparties.repository.js';
import {
  findOfframpById,
  insertOfframp,
  listOfframpsForUser,
  markOfframpSubmitted,
  recordProviderStatus,
  recordSubmitAttempt,
  transitionOfframp,
  type OfframpRecord,
} from '../../repositories/offramps.repository.js';
import { AppError, badRequest, insufficientFunds, invalidDestination, notFound } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import { formatMinorUnits } from '../../utils/money.js';
import {
  ensureUserAccounts,
  getAccountId,
  getUserBalances,
  postLedgerTransaction,
} from '../ledger/ledger.service.js';
import {
  getUsdNgnRate,
  getUsdPrices,
  PRICE_DECIMALS,
  toScaled,
  usdToNgnScaled,
} from '../prices/prices.service.js';
import { notifyOfframpCompleted } from '../notifications/notifications.service.js';
import { getRecipient } from '../recipients/recipients.service.js';

export type Offramp = OfframpRecord;

const PRICE_SCALE = 10n ** BigInt(PRICE_DECIMALS);
const MIN_USD_CENTS = toScaled(config.offramp.minUsd) / (PRICE_SCALE / 100n);
const MAX_REASON_LENGTH = 500;

/** Anchor statuses that are final. Anything else (PENDING, PROCESSING, SENT, …) is still in flight. */
const SUCCESS_STATUSES = new Set(['COMPLETED', 'SETTLED']);
const FAILURE_STATUSES = new Set([
  'FAILED',
  'REVERSED',
  'RETURNED',
  'REJECTED',
  'CANCELED',
  'DISHONORED',
  'NOT_VALID',
]);

const providerUnavailable = (): AppError =>
  new AppError(502, 'UPSTREAM_ERROR', 'Our payout partner is unavailable, try again shortly');

// ---- Quote ----

/** The user states what to sell either in crypto (base units) or as a USD value (cents). */
export type OfframpAmount = { amount: bigint } | { usdCents: bigint };

export type OfframpInput = OfframpAmount & {
  asset: AssetSymbol;
  recipientId: string;
  rail?: PayoutRailType | undefined;
};

export interface OfframpQuote {
  asset: AssetSymbol;
  /** Crypto to sell, in base units. */
  amount: bigint;
  rail: PayoutRailType;
  fiatCurrency: 'NGN' | 'USD';
  /** What the recipient receives: kobo or cents. */
  fiatAmount: bigint;
  usdValueCents: bigint;
  /** The sale's worth in kobo; null only for a USD payout when no fresh NGN rate is available. */
  ngnValueKobo: bigint | null;
  /** USD per whole unit of the asset, scaled by 10^PRICE_DECIMALS. */
  assetUsdRate: bigint;
  /** NGN per USD, scaled by 10^PRICE_DECIMALS; always set for NIP payouts. */
  usdNgnRate: bigint | null;
  minUsdCents: bigint;
}

const resolveRail = (recipient: Recipient, requested: PayoutRailType | undefined): PayoutRailType => {
  if (recipient.country === 'NG') {
    if (requested && requested !== 'nip') throw badRequest('Nigerian recipients are paid by NIP transfer');
    return 'nip';
  }
  const available: PayoutRailType[] = [];
  if (recipient.achRoutingNumber) available.push('ach');
  if (recipient.wireRoutingNumber) available.push('wire');
  if (requested === 'nip') throw badRequest('NIP is only for Nigerian recipients; choose ach or wire');
  if (requested) {
    if (!available.includes(requested)) {
      throw badRequest(`This recipient has no ${requested.toUpperCase()} details`);
    }
    return requested;
  }
  const [only, other] = available;
  if (only && !other) return only;
  throw badRequest('This recipient accepts ACH and wire: set rail to "ach" or "wire"');
};

/** A stale market price is never used to price a sale. */
const assetUsdRateFor = async (asset: AssetSymbol): Promise<bigint> => {
  const { prices, stale } = await getUsdPrices();
  const price = prices.get(asset);
  if (!price?.scaled || (price.source === 'market' && stale)) {
    throw new AppError(502, 'UPSTREAM_ERROR', `The ${asset} price is unavailable, try again shortly`);
  }
  return price.scaled;
};

/** The smallest crypto amount worth at least `usdCents`: rounded up, so the user gets what they typed. */
const assetAmountForUsd = (usdCents: bigint, assetUsdRate: bigint, decimals: number): bigint => {
  const numerator = usdCents * (PRICE_SCALE / 100n) * 10n ** BigInt(decimals);
  return (numerator + assetUsdRate - 1n) / assetUsdRate;
};

const computeQuote = async (
  asset: AssetSymbol,
  requested: OfframpAmount,
  rail: PayoutRailType,
): Promise<OfframpQuote> => {
  const assetUsdRate = await assetUsdRateFor(asset);
  const { decimals } = getAsset(asset);
  const amount =
    'amount' in requested ? requested.amount : assetAmountForUsd(requested.usdCents, assetUsdRate, decimals);
  if (amount <= 0n) throw badRequest('Amount must be greater than zero');
  const usdScaled = (amount * assetUsdRate) / 10n ** BigInt(decimals);
  const usdValueCents = (usdScaled * 100n) / PRICE_SCALE;
  if (usdValueCents < MIN_USD_CENTS) {
    throw badRequest(
      `The minimum cash out is $${formatMinorUnits(MIN_USD_CENTS)}; this amount is worth $${formatMinorUnits(usdValueCents)}`,
    );
  }
  const ngnRate = await getUsdNgnRate();
  if (rail === 'nip' && !ngnRate) {
    throw new AppError(502, 'UPSTREAM_ERROR', 'The NGN rate is unavailable, try again shortly');
  }
  const ngnValueKobo = ngnRate ? (usdToNgnScaled(usdScaled, ngnRate) * 100n) / PRICE_SCALE : null;
  return {
    asset,
    amount,
    rail,
    fiatCurrency: rail === 'nip' ? 'NGN' : 'USD',
    fiatAmount: rail === 'nip' ? (ngnValueKobo ?? 0n) : usdValueCents,
    usdValueCents,
    ngnValueKobo,
    assetUsdRate,
    usdNgnRate: ngnRate?.scaled ?? null,
    minUsdCents: MIN_USD_CENTS,
  };
};

export const quoteOfframp = async (
  userId: string,
  input: OfframpInput,
): Promise<{ quote: OfframpQuote; recipient: Recipient }> => {
  const recipient = await getRecipient(userId, input.recipientId);
  const quote = await computeQuote(input.asset, input, resolveRail(recipient, input.rail));
  return { quote, recipient };
};

/** A stored cash out's worth in kobo, at the rate it was priced with. */
export const ngnValueKoboOf = (offramp: Offramp): bigint | null => {
  if (offramp.rail === 'nip') return offramp.fiatAmount;
  return offramp.usdNgnRate === null ? null : (offramp.usdValueCents * offramp.usdNgnRate) / PRICE_SCALE;
};

// ---- Anchor counterparty ----

const counterpartyType = (rail: PayoutRailType): AnchorCounterparty['type'] =>
  rail === 'nip' ? 'CounterParty' : 'USCounterParty';

const createCounterparty = async (
  recipient: Recipient,
  rail: PayoutRailType,
): Promise<AnchorCounterparty> => {
  const holder = { accountName: recipient.accountHolderName, accountNumber: recipient.accountNumber };
  if (rail === 'nip') {
    if (!recipient.bankCode) throw invalidDestination('Recipient has no bank code');
    return createNgCounterparty({ ...holder, bankCode: recipient.bankCode });
  }
  // Wires carry no account type; Anchor still requires one on every US counterparty.
  const accountType = recipient.achAccountType === 'savings' ? 'SAVINGS' : 'CHECKING';
  if (rail === 'ach') {
    if (!recipient.achRoutingNumber) throw invalidDestination('Recipient has no ACH details');
    return createUsCounterparty({ ...holder, routingNumber: recipient.achRoutingNumber, accountType });
  }
  const { wireRoutingNumber, email, addressLine1, city, state, postalCode } = recipient;
  if (!wireRoutingNumber || !email || !addressLine1 || !city || !state || !postalCode) {
    throw invalidDestination('Recipient is missing wire details (routing number, email or address)');
  }
  return createUsCounterparty({
    ...holder,
    routingNumber: wireRoutingNumber,
    accountType,
    wire: {
      beneficiaryType: recipient.holderType === 'business' ? 'BUSINESS' : 'INDIVIDUAL',
      email,
      address: { line1: addressLine1, line2: recipient.addressLine2, city, state, postalCode },
    },
  });
};

const ensureCounterparty = async (
  recipient: Recipient,
  rail: PayoutRailType,
): Promise<{ id: string; accountName: string }> => {
  const cached = await findAnchorCounterparty(db, recipient.id, rail);
  if (cached) return { id: cached.counterpartyId, accountName: cached.accountName };
  let created: AnchorCounterparty;
  try {
    created = await createCounterparty(recipient, rail);
  } catch (err) {
    if (isAnchorError(err) && err.outcome === 'rejected') {
      throw invalidDestination(`The bank details were rejected: ${err.detail}`);
    }
    if (isAnchorError(err)) throw providerUnavailable();
    throw err;
  }
  const saved = await saveAnchorCounterparty(db, {
    recipientId: recipient.id,
    rail,
    counterpartyId: created.id,
    counterpartyType: created.type,
    accountName: created.accountName,
  });
  return { id: saved.counterpartyId, accountName: saved.accountName };
};

// ---- Ledger ----

const pendingAndUserIds = async (
  tx: Tx,
  offramp: Offramp,
): Promise<{ pendingId: string; userId: string }> => {
  const [pendingId, userId] = await Promise.all([
    getAccountId(tx, { type: 'pending_outbound', asset: offramp.asset }),
    getAccountId(tx, { type: 'user', asset: offramp.asset, userId: offramp.userId }),
  ]);
  return { pendingId, userId };
};

const truncate = (reason: string): string => reason.slice(0, MAX_REASON_LENGTH);

/** The fiat left our account: the reserved crypto becomes Pila's (treasury). */
const completeOfframp = async (offramp: Offramp, providerStatus: string): Promise<Offramp> => {
  const completed = await db.transaction(async (tx) => {
    const moved = await transitionOfframp(tx, offramp.id, ['pending', 'processing'], {
      status: 'completed',
      providerStatus,
      completedAt: new Date(),
    });
    if (!moved) return undefined;
    const [pendingId, treasuryId] = await Promise.all([
      getAccountId(tx, { type: 'pending_outbound', asset: offramp.asset }),
      getAccountId(tx, { type: 'treasury', asset: offramp.asset }),
    ]);
    await postLedgerTransaction(tx, {
      type: 'offramp_settle',
      asset: offramp.asset,
      referenceKey: `offramp:${offramp.id}:settle`,
      metadata: { offrampId: offramp.id, anchorTransferId: offramp.anchorTransferId },
      entries: [
        { accountId: pendingId, direction: 'debit', amount: offramp.amount },
        { accountId: treasuryId, direction: 'credit', amount: offramp.amount },
      ],
    });
    return moved;
  });
  if (!completed) return reload(offramp.id);
  logger.info({ offrampId: offramp.id, providerStatus }, 'Offramp completed');
  // Only the caller whose conditional update moved the row to completed gets here, so the API,
  // the worker and a webhook racing on the same payout still send exactly one email. Never rejects.
  void notifyOfframpCompleted(completed);
  return completed;
};

/** No fiat left our account: return the reserved crypto to the user. */
const failOfframp = async (offramp: Offramp, reason: string, providerStatus?: string): Promise<Offramp> => {
  const failed = await db.transaction(async (tx) => {
    const moved = await transitionOfframp(tx, offramp.id, ['pending', 'processing'], {
      status: 'failed',
      failureReason: truncate(reason),
      ...(providerStatus ? { providerStatus } : {}),
    });
    if (!moved) return undefined;
    const { pendingId, userId } = await pendingAndUserIds(tx, offramp);
    await postLedgerTransaction(tx, {
      type: 'offramp_reverse',
      asset: offramp.asset,
      referenceKey: `offramp:${offramp.id}:reverse`,
      metadata: { offrampId: offramp.id, reason: truncate(reason) },
      entries: [
        { accountId: pendingId, direction: 'debit', amount: offramp.amount },
        { accountId: userId, direction: 'credit', amount: offramp.amount },
      ],
    });
    return moved;
  });
  if (failed)
    logger.warn({ offrampId: offramp.id, reason, providerStatus }, 'Offramp failed; funds returned');
  return failed ?? (await reload(offramp.id));
};

/** The bank sent the fiat back after it had completed: buy the crypto back out of treasury. */
const reverseCompletedOfframp = async (offramp: Offramp, providerStatus: string): Promise<Offramp> => {
  const reversed = await db.transaction(async (tx) => {
    const moved = await transitionOfframp(tx, offramp.id, ['completed'], {
      status: 'reversed',
      providerStatus,
      failureReason: `Payout ${providerStatus.toLowerCase()} by the receiving bank`,
    });
    if (!moved) return undefined;
    const [treasuryId, userId] = await Promise.all([
      getAccountId(tx, { type: 'treasury', asset: offramp.asset }),
      getAccountId(tx, { type: 'user', asset: offramp.asset, userId: offramp.userId }),
    ]);
    await postLedgerTransaction(tx, {
      type: 'offramp_reverse',
      asset: offramp.asset,
      referenceKey: `offramp:${offramp.id}:reverse`,
      metadata: { offrampId: offramp.id, providerStatus, afterCompletion: true },
      entries: [
        { accountId: treasuryId, direction: 'debit', amount: offramp.amount },
        { accountId: userId, direction: 'credit', amount: offramp.amount },
      ],
    });
    return moved;
  });
  if (reversed)
    logger.warn({ offrampId: offramp.id, providerStatus }, 'Completed offramp reversed; funds returned');
  return reversed ?? (await reload(offramp.id));
};

const reload = async (id: string): Promise<Offramp> => {
  const offramp = await findOfframpById(db, id);
  if (!offramp) throw notFound('Cash out not found');
  return offramp;
};

// ---- Anchor transfer lifecycle ----

/** Records what Anchor says about our transfer and finalizes when it is final. */
const applyAnchorTransfer = async (offramp: Offramp, transfer: AnchorTransfer): Promise<Offramp> => {
  let current = offramp;
  if (current.status === 'pending') {
    current =
      (await markOfframpSubmitted(db, current.id, {
        anchorTransferId: transfer.id,
        providerStatus: transfer.status,
      })) ?? (await reload(current.id));
  }
  if (current.status === 'completed' && FAILURE_STATUSES.has(transfer.status)) {
    return reverseCompletedOfframp(current, transfer.status);
  }
  if (current.status !== 'pending' && current.status !== 'processing') return current;
  if (SUCCESS_STATUSES.has(transfer.status)) return completeOfframp(current, transfer.status);
  if (FAILURE_STATUSES.has(transfer.status)) {
    return failOfframp(
      current,
      transfer.failureReason ?? `Payout ${transfer.status.toLowerCase()}`,
      transfer.status,
    );
  }
  if (transfer.status !== current.providerStatus) await recordProviderStatus(db, current.id, transfer.status);
  return { ...current, providerStatus: transfer.status };
};

const SEC_CODE = { individual: 'PPD', business: 'CCD' } as const;

/**
 * Sends the payout to Anchor. Only a definite rejection is refunded here; a 5xx or timeout may have
 * created the transfer, so it stays pending and the worker settles it by looking up our reference.
 */
const submitToAnchor = async (offramp: Offramp): Promise<Offramp> => {
  try {
    const transfer = await initiateTransfer({
      rail: offramp.rail,
      currency: offramp.fiatCurrency,
      amount: offramp.fiatAmount,
      reason: `Pila cash out ${offramp.reference}`,
      reference: offramp.reference,
      counterparty: { id: offramp.anchorCounterpartyId, type: counterpartyType(offramp.rail) },
      ...(offramp.rail === 'ach' ? { secCode: SEC_CODE[offramp.destination.holderType] } : {}),
    });
    logger.info(
      { offrampId: offramp.id, anchorTransferId: transfer.id, status: transfer.status },
      'Payout submitted',
    );
    return await applyAnchorTransfer(offramp, transfer);
  } catch (err) {
    // A retry's rejection does not prove an earlier attempt (whose outcome was unknown) failed.
    if (isDuplicateReference(err) || (isAnchorError(err) && offramp.submitAttempts > 1)) {
      const existing = await findTransferByReference(offramp.reference);
      if (existing) return applyAnchorTransfer(offramp, existing);
    }
    if (isAnchorError(err) && err.outcome !== 'unknown') {
      return failOfframp(offramp, `Payout rejected: ${err.detail}`);
    }
    logger.error(
      { err, offrampId: offramp.id },
      'Payout submit outcome unknown; left pending for the worker',
    );
    return offramp;
  }
};

const toDestination = (
  recipient: Recipient,
  rail: PayoutRailType,
  accountName: string,
): OfframpDestination => ({
  nickname: recipient.nickname,
  country: recipient.country,
  accountName,
  accountNumber: recipient.accountNumber,
  bankName: recipient.bankName,
  bankCode: recipient.bankCode,
  routingNumber:
    rail === 'ach' ? recipient.achRoutingNumber : rail === 'wire' ? recipient.wireRoutingNumber : null,
  holderType: recipient.holderType,
});

/** Anchor references must be lowercase alphanumeric. */
const referenceFor = (id: string): string => `pila${id.replace(/-/g, '')}`;

export const createOfframp = async (userId: string, input: OfframpInput): Promise<Offramp> => {
  const { quote, recipient } = await quoteOfframp(userId, input);
  const balance = (await getUserBalances(db, userId)).find((b) => b.asset === input.asset)?.balance ?? 0n;
  // Checked before any provider call; the ledger enforces it again under lock.
  if (balance < quote.amount) throw insufficientFunds();

  const counterparty = await ensureCounterparty(recipient, quote.rail);
  const id = randomUUID();
  const offramp = await db.transaction(async (tx) => {
    const created = await insertOfframp(tx, {
      id,
      userId,
      recipientId: recipient.id,
      asset: quote.asset,
      amount: quote.amount,
      rail: quote.rail,
      fiatCurrency: quote.fiatCurrency,
      fiatAmount: quote.fiatAmount,
      usdValueCents: quote.usdValueCents,
      assetUsdRate: quote.assetUsdRate,
      usdNgnRate: quote.usdNgnRate,
      destination: toDestination(recipient, quote.rail, counterparty.accountName),
      reference: referenceFor(id),
      anchorCounterpartyId: counterparty.id,
      submitAttempts: 1,
      lastAttemptAt: new Date(),
    });
    await ensureUserAccounts(tx, userId);
    const { pendingId, userId: userAccountId } = await pendingAndUserIds(tx, created);
    await postLedgerTransaction(tx, {
      type: 'offramp_reserve',
      asset: created.asset,
      referenceKey: `offramp:${created.id}:reserve`,
      metadata: { offrampId: created.id, rail: created.rail, fiatCurrency: created.fiatCurrency },
      entries: [
        { accountId: userAccountId, direction: 'debit', amount: created.amount },
        { accountId: pendingId, direction: 'credit', amount: created.amount },
      ],
    });
    return created;
  });
  return submitToAnchor(offramp);
};

// ---- Reconciliation (worker and webhook) ----

const msSince = (date: Date | null): number => (date ? Date.now() - date.getTime() : Infinity);

/** Back off on long-running payouts (ACH can take days): poll at most every age/10, capped at 10 minutes. */
const pollDueMs = (offramp: Offramp): number =>
  Math.max(config.anchor.pollIntervalMs, Math.min(msSince(offramp.createdAt) / 10, 10 * 60_000));

/**
 * Brings one offramp in line with Anchor. `force` skips the polling back-off (used by webhooks).
 * Safe to run concurrently with itself and with createOfframp: every final transition is conditional.
 */
export const syncOfframp = async (offramp: Offramp, options: { force?: boolean } = {}): Promise<Offramp> => {
  if (offramp.status === 'pending') {
    if (!options.force && msSince(offramp.lastAttemptAt) < config.offramp.submitRetrySeconds * 1000)
      return offramp;
    const existing = await findTransferByReference(offramp.reference);
    if (existing) return applyAnchorTransfer(offramp, existing);
    if (offramp.submitAttempts >= config.offramp.maxSubmitAttempts) {
      return failOfframp(offramp, 'The payout could not be submitted to our payout partner');
    }
    await recordSubmitAttempt(db, offramp.id);
    return submitToAnchor({ ...offramp, submitAttempts: offramp.submitAttempts + 1 });
  }
  if (!offramp.anchorTransferId) return offramp;
  if (offramp.status === 'processing') {
    if (!options.force && msSince(offramp.lastCheckedAt) < pollDueMs(offramp)) return offramp;
    return applyAnchorTransfer(offramp, await verifyTransfer(offramp.anchorTransferId));
  }
  if (offramp.status === 'completed' && options.force) {
    return applyAnchorTransfer(offramp, await verifyTransfer(offramp.anchorTransferId));
  }
  return offramp;
};

// ---- Reads ----

export const getOfframpForUser = async (userId: string, id: string): Promise<Offramp> => {
  const offramp = await findOfframpById(db, id);
  if (offramp?.userId !== userId) throw notFound('Cash out not found');
  return offramp;
};

export const listOfframps = async (
  userId: string,
  options: { limit: number; before?: Date | undefined },
): Promise<Offramp[]> => listOfframpsForUser(db, userId, options);
