import { randomUUID } from 'node:crypto';
import { getAsset, type AssetSymbol } from '../../config/assets.js';
import { config } from '../../config/index.js';
import { db } from '../../db/client.js';
import { findAccountByKey } from '../../repositories/accounts.repository.js';
import {
  acquireFaucetLock,
  findFaucetClaimForUser,
  findLatestFaucetClaim,
  insertFaucetClaim,
  listFaucetClaimsForUser,
  type FaucetClaimRecord,
} from '../../repositories/faucet.repository.js';
import { findUserById } from '../../repositories/users.repository.js';
import { AppError, forbidden, notFound, unauthorized } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import { toBaseUnits, toDisplay } from '../../utils/money.js';
import {
  ensureSystemAccounts,
  ensureUserAccounts,
  getAccountId,
  postLedgerTransaction,
} from '../ledger/ledger.service.js';

export const FAUCET_ASSETS = ['SUSD', 'CKB'] as const satisfies readonly AssetSymbol[];
export type FaucetAsset = (typeof FAUCET_ASSETS)[number];

export const FAUCET_COOLDOWN_SECONDS = 3600;
const FAUCET_COOLDOWN_MS = FAUCET_COOLDOWN_SECONDS * 1000;

export const FAUCET_AMOUNTS: Record<FaucetAsset, bigint> = {
  SUSD: toBaseUnits('5', 'SUSD'),
  CKB: toBaseUnits('100', 'CKB'),
};

export interface FaucetAssetStatus {
  asset: FaucetAsset;
  name: string;
  amount: bigint;
  available: boolean;
  lastClaimedAt: Date | null;
  nextAvailableAt: Date | null;
  remainingSeconds: number;
}

export interface FaucetStatus {
  network: typeof config.fiber.network;
  cooldownSeconds: number;
  assets: FaucetAssetStatus[];
}

export interface ClaimFaucetResult {
  claim: FaucetClaimRecord;
  nextAvailableAt: Date;
  cooldownSeconds: number;
  balance: bigint;
}

const formatRemainingTime = (seconds: number): string => {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
};

const buildAssetStatus = (asset: FaucetAsset, latest: FaucetClaimRecord | undefined, nowMs: number): FaucetAssetStatus => {
  const { name } = getAsset(asset);
  const amount = FAUCET_AMOUNTS[asset];
  if (!latest) {
    return {
      asset,
      name,
      amount,
      available: true,
      lastClaimedAt: null,
      nextAvailableAt: null,
      remainingSeconds: 0,
    };
  }
  const nextAvailableMs = latest.createdAt.getTime() + FAUCET_COOLDOWN_MS;
  const remainingMs = nextAvailableMs - nowMs;
  const available = remainingMs <= 0;
  return {
    asset,
    name,
    amount,
    available,
    lastClaimedAt: latest.createdAt,
    nextAvailableAt: available ? null : new Date(nextAvailableMs),
    remainingSeconds: available ? 0 : Math.ceil(remainingMs / 1000),
  };
};

export const getFaucetStatus = async (userId: string): Promise<FaucetStatus> => {
  const nowMs = Date.now();
  const latestClaims = await Promise.all(
    FAUCET_ASSETS.map(async (asset) => ({
      asset,
      latest: await findLatestFaucetClaim(db, userId, asset),
    })),
  );
  return {
    network: config.fiber.network,
    cooldownSeconds: FAUCET_COOLDOWN_SECONDS,
    assets: latestClaims.map(({ asset, latest }) => buildAssetStatus(asset, latest, nowMs)),
  };
};

export const claimFaucet = async (userId: string, asset: FaucetAsset): Promise<ClaimFaucetResult> => {
  const user = await findUserById(db, userId);
  if (!user) throw unauthorized();
  if (user.status === 'suspended') throw forbidden('Account suspended');

  const amount = FAUCET_AMOUNTS[asset];

  const result = await db.transaction(async (tx) => {
    await acquireFaucetLock(tx, userId, asset);

    const latest = await findLatestFaucetClaim(tx, userId, asset);
    if (latest) {
      const nextAvailableMs = latest.createdAt.getTime() + FAUCET_COOLDOWN_MS;
      const remainingMs = nextAvailableMs - Date.now();
      if (remainingMs > 0) {
        const remainingSeconds = Math.ceil(remainingMs / 1000);
        const nextAvailableAt = new Date(nextAvailableMs);
        throw new AppError(
          429,
          'RATE_LIMITED',
          `You already claimed ${asset} recently. Try again in ${formatRemainingTime(remainingSeconds)}.`,
          {
            asset,
            lastClaimedAt: latest.createdAt.toISOString(),
            nextAvailableAt: nextAvailableAt.toISOString(),
            remainingSeconds,
          },
        );
      }
    }

    await ensureSystemAccounts(tx);
    await ensureUserAccounts(tx, userId);

    const [floatId, userAccountId] = await Promise.all([
      getAccountId(tx, { type: 'node_float', asset }),
      getAccountId(tx, { type: 'user', asset, userId }),
    ]);

    const claimId = randomUUID();
    const { transaction } = await postLedgerTransaction(tx, {
      type: 'faucet',
      asset,
      referenceKey: `faucet:${claimId}`,
      metadata: { faucetClaimId: claimId, userId },
      entries: [
        { accountId: floatId, direction: 'debit', amount },
        { accountId: userAccountId, direction: 'credit', amount },
      ],
    });

    const claim = await insertFaucetClaim(tx, {
      id: claimId,
      userId,
      asset,
      amount,
      ledgerTransactionId: transaction.id,
    });

    const updatedAccount = await findAccountByKey(tx, { type: 'user', asset, userId });
    const balance = updatedAccount?.balance ?? amount;
    const nextAvailableAt = new Date(claim.createdAt.getTime() + FAUCET_COOLDOWN_MS);

    return {
      claim,
      nextAvailableAt,
      cooldownSeconds: FAUCET_COOLDOWN_SECONDS,
      balance,
    };
  });

  logger.info(
    {
      userId,
      claimId: result.claim.id,
      asset,
      amount: toDisplay(amount, asset),
      ledgerTransactionId: result.claim.ledgerTransactionId,
    },
    'Testnet faucet claimed',
  );

  return result;
};

export const listFaucetClaims = async (
  userId: string,
  options: { limit: number; before?: Date },
): Promise<FaucetClaimRecord[]> => listFaucetClaimsForUser(db, userId, options);

export const getFaucetClaim = async (userId: string, id: string): Promise<FaucetClaimRecord> => {
  const claim = await findFaucetClaimForUser(db, id, userId);
  if (!claim) throw notFound('Faucet claim not found');
  return claim;
};
