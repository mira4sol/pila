import { ASSET_SYMBOLS, type AssetSymbol } from '../../config/assets.js';
import { db } from '../../db/client.js';
import type { User, UserRole } from '../../db/schema.js';
import {
  getPlatformActivityStats,
  getPlatformAssetHoldings,
  getPlatformUserStats,
  getTodayVolumeByAsset,
  getUserActivityCounts,
  listFilteredUsers,
  listRecentUsers,
  listUserAccountBalances,
  type PlatformActivityStats,
  type PlatformUserStats,
  type UserActivityCounts,
} from '../../repositories/admin.repository.js';
import { listInvoicesForUser } from '../../repositories/invoices.repository.js';
import { findLatestKycVerificationForUser } from '../../repositories/kyc.repository.js';
import { listOfframpsForUser } from '../../repositories/offramps.repository.js';
import { listTransfersForUser } from '../../repositories/transfers.repository.js';
import {
  findUserById,
  findUserEmailsByIds,
  updateUserKycStatus,
  updateUserRole,
} from '../../repositories/users.repository.js';
import { badRequest, notFound } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import { toDisplay } from '../../utils/money.js';
import {
  computeSharePercent,
  exactPrice,
  formatUsdInNgn,
  toTwoDecimals,
  valueBalanceScaled,
} from '../../utils/valuation.js';
import { getUsdNgnRate, getUsdPrices, type AssetUsdPrice, type UsdNgnRate } from '../prices/prices.service.js';
import { getWalletValuation } from '../wallet/wallet.service.js';

export type AdminUsersSort = 'holdings_desc' | 'holdings_asc' | 'newest' | 'oldest' | 'email_asc';
export type AdminUpdatableKycStatus = Extract<User['kycStatus'], 'unverified' | 'pending' | 'verified'>;

export interface AdminUserAssetResponse {
  asset: AssetSymbol;
  amount: string;
  baseUnits: string;
  priceUsd: string | null;
  priceNgn: string | null;
  priceSource: 'fixed' | 'market';
  valueUsd: string | null;
  valueNgn: string | null;
  sharePercent: number;
}

export interface AdminUserSummaryResponse {
  id: string;
  email: string;
  role: UserRole;
  status: User['status'];
  kycStatus: User['kycStatus'];
  kycCompleted: boolean;
  country: string | null;
  defaultCurrency: string | null;
  createdAt: string;
  totalUsd: string;
  totalNgn: string | null;
  complete: boolean;
  nonZeroAssetsCount: number;
  assets: AdminUserAssetResponse[];
}

export interface AdminPlatformAssetHoldingResponse {
  asset: AssetSymbol;
  amount: string;
  baseUnits: string;
  holdersCount: number;
  priceUsd: string | null;
  priceNgn: string | null;
  priceSource: 'fixed' | 'market';
  valueUsd: string | null;
  valueNgn: string | null;
  sharePercent: number;
}

export interface AdminTodayAssetVolumeResponse {
  asset: AssetSymbol;
  totalAmount: string;
  totalBaseUnits: string;
  depositAmount: string;
  transferAmount: string;
  internalTransferAmount: string;
  externalTransferAmount: string;
  offrampAmount: string;
  txCount: number;
  depositCount: number;
  transferCount: number;
  offrampCount: number;
  valueUsd: string | null;
  valueNgn: string | null;
  sharePercent: number;
}

export interface AdminOverviewResponse {
  users: PlatformUserStats;
  holdings: {
    totalUsd: string;
    totalNgn: string | null;
    usdNgnRate: string | null;
    usdNgnRateAsOf: string | null;
    complete: boolean;
    pricesAsOf: string | null;
    pricesStale: boolean;
    assets: AdminPlatformAssetHoldingResponse[];
  };
  today: {
    since: string;
    totalMovedUsd: string;
    totalMovedNgn: string | null;
    complete: boolean;
    totalTxCount: number;
    depositCount: number;
    transferCount: number;
    offrampCount: number;
    byAsset: AdminTodayAssetVolumeResponse[];
  };
  activity: PlatformActivityStats;
  recentUsers: AdminUserSummaryResponse[];
}

export interface AdminUsersListQuery {
  q?: string | undefined;
  kyc?: User['kycStatus'] | undefined;
  role?: UserRole | undefined;
  sort: AdminUsersSort;
  limit: number;
  offset: number;
}

export interface AdminUsersListResponse {
  summary: {
    totalUsers: number;
    filteredUsers: number;
    verifiedCount: number;
    kycCounts: PlatformUserStats['kyc'];
    totalHoldingsUsd: string;
    totalHoldingsNgn: string | null;
    usdNgnRate: string | null;
    pricesAsOf: string | null;
    pricesStale: boolean;
  };
  total: number;
  limit: number;
  offset: number;
  users: AdminUserSummaryResponse[];
}

export interface AdminUserTransactionResponse {
  id: string;
  kind: 'deposit' | 'internal_transfer' | 'external_transfer' | 'offramp';
  direction: 'in' | 'out';
  status: string;
  asset: AssetSymbol;
  amount: string;
  valueUsd: string | null;
  valueNgn: string | null;
  counterparty: string | null;
  reference: string | null;
  createdAt: string;
}

export interface AdminUserDetailResponse {
  user: {
    id: string;
    email: string;
    role: UserRole;
    status: User['status'];
    kycStatus: User['kycStatus'];
    kycCompleted: boolean;
    country: string | null;
    defaultCurrency: string | null;
    createdAt: string;
    updatedAt: string;
  };
  kyc: {
    status: User['kycStatus'];
    latestVerification: {
      referenceId: string;
      status: string;
      resultSummary: Record<string, unknown> | null;
      createdAt: string;
      updatedAt: string;
    } | null;
  };
  portfolio: {
    totalUsd: string;
    totalNgn: string | null;
    usdNgnRate: string | null;
    usdNgnRateAsOf: string | null;
    complete: boolean;
    pricesAsOf: string | null;
    pricesStale: boolean;
    assets: AdminUserAssetResponse[];
  };
  activity: UserActivityCounts;
  recentTransactions: AdminUserTransactionResponse[];
}

export interface AdminUserMutationResponse {
  id: string;
  email: string;
  role: UserRole;
  status: User['status'];
  kycStatus: User['kycStatus'];
  kycCompleted: boolean;
  updatedAt: string;
}

const startOfTodayUtc = (): Date => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
};

const groupBalancesByUser = (
  rows: readonly { userId: string; asset: string; balance: bigint }[],
): Map<string, Map<string, bigint>> => {
  const byUser = new Map<string, Map<string, bigint>>();
  for (const row of rows) {
    let map = byUser.get(row.userId);
    if (!map) {
      map = new Map();
      byUser.set(row.userId, map);
    }
    map.set(row.asset, row.balance);
  }
  return byUser;
};

interface ValuedUserSummary {
  totalScaled: bigint;
  response: AdminUserSummaryResponse;
}

const buildUserSummary = (
  user: User,
  balances: ReadonlyMap<string, bigint> | undefined,
  prices: ReadonlyMap<AssetSymbol, AssetUsdPrice>,
  rate: UsdNgnRate | null,
): ValuedUserSummary => {
  const evaluated = ASSET_SYMBOLS.map((asset) => {
    const balance = balances?.get(asset) ?? 0n;
    const price = prices.get(asset);
    const priceScaled = price?.scaled ?? null;
    const valueScaled = valueBalanceScaled(balance, asset, price);
    return {
      asset,
      balance,
      priceScaled,
      priceSource: price?.source ?? ('market' as const),
      valueScaled,
    };
  });

  const totalScaled = evaluated.reduce((sum, a) => sum + (a.valueScaled ?? 0n), 0n);
  const complete = evaluated.every((a) => a.valueScaled !== null || a.balance === 0n);
  const nonZeroAssetsCount = evaluated.filter((a) => a.balance > 0n).length;

  const assets: AdminUserAssetResponse[] = evaluated.map((a) => ({
    asset: a.asset,
    amount: toDisplay(a.balance, a.asset),
    baseUnits: a.balance.toString(),
    priceUsd: a.priceScaled === null ? null : exactPrice(a.priceScaled),
    priceNgn: formatUsdInNgn(a.priceScaled, rate, exactPrice),
    priceSource: a.priceSource,
    valueUsd: a.valueScaled === null ? null : toTwoDecimals(a.valueScaled),
    valueNgn: formatUsdInNgn(a.valueScaled, rate, toTwoDecimals),
    sharePercent: computeSharePercent(a.valueScaled, totalScaled),
  }));

  return {
    totalScaled,
    response: {
      id: user.id,
      email: user.email,
      role: user.role,
      status: user.status,
      kycStatus: user.kycStatus,
      kycCompleted: user.kycStatus === 'verified',
      country: user.country,
      defaultCurrency: user.defaultCurrency,
      createdAt: user.createdAt.toISOString(),
      totalUsd: toTwoDecimals(totalScaled),
      totalNgn: formatUsdInNgn(totalScaled, rate, toTwoDecimals),
      complete,
      nonZeroAssetsCount,
      assets,
    },
  };
};

export const getAdminOverview = async (): Promise<AdminOverviewResponse> => {
  const sinceUtc = startOfTodayUtc();
  const [userStats, holdingRows, todayByAssetMap, activity, recentUserRows, priceSnapshot, usdNgnRate] =
    await Promise.all([
      getPlatformUserStats(db),
      getPlatformAssetHoldings(db),
      getTodayVolumeByAsset(db, sinceUtc),
      getPlatformActivityStats(db),
      listRecentUsers(db, 5),
      getUsdPrices(),
      getUsdNgnRate(),
    ]);

  const recentBalances = await listUserAccountBalances(
    db,
    recentUserRows.map((u) => u.id),
  );
  const balancesByUser = groupBalancesByUser(recentBalances);
  const holdingsByAsset = new Map(holdingRows.map((row) => [row.asset, row]));

  const evaluatedHoldings = ASSET_SYMBOLS.map((asset) => {
    const row = holdingsByAsset.get(asset);
    const balance = row?.balance ?? 0n;
    const holdersCount = row?.holdersCount ?? 0;
    const price = priceSnapshot.prices.get(asset);
    const priceScaled = price?.scaled ?? null;
    const valueScaled = valueBalanceScaled(balance, asset, price);
    return {
      asset,
      balance,
      holdersCount,
      priceScaled,
      priceSource: price?.source ?? ('market' as const),
      valueScaled,
    };
  });

  const totalHoldingsScaled = evaluatedHoldings.reduce((sum, a) => sum + (a.valueScaled ?? 0n), 0n);
  const holdingsComplete = evaluatedHoldings.every((a) => a.valueScaled !== null || a.balance === 0n);

  const holdingsAssets: AdminPlatformAssetHoldingResponse[] = evaluatedHoldings.map((a) => ({
    asset: a.asset,
    amount: toDisplay(a.balance, a.asset),
    baseUnits: a.balance.toString(),
    holdersCount: a.holdersCount,
    priceUsd: a.priceScaled === null ? null : exactPrice(a.priceScaled),
    priceNgn: formatUsdInNgn(a.priceScaled, usdNgnRate, exactPrice),
    priceSource: a.priceSource,
    valueUsd: a.valueScaled === null ? null : toTwoDecimals(a.valueScaled),
    valueNgn: formatUsdInNgn(a.valueScaled, usdNgnRate, toTwoDecimals),
    sharePercent: computeSharePercent(a.valueScaled, totalHoldingsScaled),
  }));

  const evaluatedToday = ASSET_SYMBOLS.map((asset) => {
    const row = todayByAssetMap.get(asset);
    const depositAmount = row?.depositAmount ?? 0n;
    const transferAmount = row?.transferAmount ?? 0n;
    const internalTransferAmount = row?.internalTransferAmount ?? 0n;
    const externalTransferAmount = row?.externalTransferAmount ?? 0n;
    const offrampAmount = row?.offrampAmount ?? 0n;
    const totalAmount = depositAmount + transferAmount + offrampAmount;
    const depositCount = row?.depositCount ?? 0;
    const transferCount = row?.transferCount ?? 0;
    const offrampCount = row?.offrampCount ?? 0;
    const txCount = depositCount + transferCount + offrampCount;
    const price = priceSnapshot.prices.get(asset);
    const valueScaled = valueBalanceScaled(totalAmount, asset, price);
    return {
      asset,
      totalAmount,
      depositAmount,
      transferAmount,
      internalTransferAmount,
      externalTransferAmount,
      offrampAmount,
      txCount,
      depositCount,
      transferCount,
      offrampCount,
      valueScaled,
    };
  });

  const totalMovedTodayScaled = evaluatedToday.reduce((sum, a) => sum + (a.valueScaled ?? 0n), 0n);
  const todayComplete = evaluatedToday.every((a) => a.valueScaled !== null || a.totalAmount === 0n);
  const todayDepositCount = evaluatedToday.reduce((sum, a) => sum + a.depositCount, 0);
  const todayTransferCount = evaluatedToday.reduce((sum, a) => sum + a.transferCount, 0);
  const todayOfframpCount = evaluatedToday.reduce((sum, a) => sum + a.offrampCount, 0);

  const todayByAsset: AdminTodayAssetVolumeResponse[] = evaluatedToday.map((a) => ({
    asset: a.asset,
    totalAmount: toDisplay(a.totalAmount, a.asset),
    totalBaseUnits: a.totalAmount.toString(),
    depositAmount: toDisplay(a.depositAmount, a.asset),
    transferAmount: toDisplay(a.transferAmount, a.asset),
    internalTransferAmount: toDisplay(a.internalTransferAmount, a.asset),
    externalTransferAmount: toDisplay(a.externalTransferAmount, a.asset),
    offrampAmount: toDisplay(a.offrampAmount, a.asset),
    txCount: a.txCount,
    depositCount: a.depositCount,
    transferCount: a.transferCount,
    offrampCount: a.offrampCount,
    valueUsd: a.valueScaled === null ? null : toTwoDecimals(a.valueScaled),
    valueNgn: formatUsdInNgn(a.valueScaled, usdNgnRate, toTwoDecimals),
    sharePercent: computeSharePercent(a.valueScaled, totalMovedTodayScaled),
  }));

  const recentUsers = recentUserRows.map(
    (user) => buildUserSummary(user, balancesByUser.get(user.id), priceSnapshot.prices, usdNgnRate).response,
  );

  return {
    users: userStats,
    holdings: {
      totalUsd: toTwoDecimals(totalHoldingsScaled),
      totalNgn: formatUsdInNgn(totalHoldingsScaled, usdNgnRate, toTwoDecimals),
      usdNgnRate: usdNgnRate === null ? null : exactPrice(usdNgnRate.scaled),
      usdNgnRateAsOf: usdNgnRate?.asOf.toISOString() ?? null,
      complete: holdingsComplete,
      pricesAsOf: priceSnapshot.asOf?.toISOString() ?? null,
      pricesStale: priceSnapshot.stale,
      assets: holdingsAssets,
    },
    today: {
      since: sinceUtc.toISOString(),
      totalMovedUsd: toTwoDecimals(totalMovedTodayScaled),
      totalMovedNgn: formatUsdInNgn(totalMovedTodayScaled, usdNgnRate, toTwoDecimals),
      complete: todayComplete,
      totalTxCount: todayDepositCount + todayTransferCount + todayOfframpCount,
      depositCount: todayDepositCount,
      transferCount: todayTransferCount,
      offrampCount: todayOfframpCount,
      byAsset: todayByAsset,
    },
    activity,
    recentUsers,
  };
};

const compareUsers = (a: ValuedUserSummary, b: ValuedUserSummary, sort: AdminUsersSort): number => {
  switch (sort) {
    case 'holdings_desc':
      if (a.totalScaled !== b.totalScaled) return b.totalScaled > a.totalScaled ? 1 : -1;
      return b.response.createdAt.localeCompare(a.response.createdAt);
    case 'holdings_asc':
      if (a.totalScaled !== b.totalScaled) return a.totalScaled > b.totalScaled ? 1 : -1;
      return b.response.createdAt.localeCompare(a.response.createdAt);
    case 'newest':
      return b.response.createdAt.localeCompare(a.response.createdAt);
    case 'oldest':
      return a.response.createdAt.localeCompare(b.response.createdAt);
    case 'email_asc':
      return a.response.email.localeCompare(b.response.email);
  }
};

export const listAdminUsers = async (query: AdminUsersListQuery): Promise<AdminUsersListResponse> => {
  const [userStats, filteredUsers, priceSnapshot, usdNgnRate] = await Promise.all([
    getPlatformUserStats(db),
    listFilteredUsers(db, { q: query.q, kycStatus: query.kyc, role: query.role }),
    getUsdPrices(),
    getUsdNgnRate(),
  ]);

  const accountRows = await listUserAccountBalances(
    db,
    filteredUsers.map((u) => u.id),
  );
  const balancesByUser = groupBalancesByUser(accountRows);

  const valued = filteredUsers.map((user) =>
    buildUserSummary(user, balancesByUser.get(user.id), priceSnapshot.prices, usdNgnRate),
  );
  valued.sort((a, b) => compareUsers(a, b, query.sort));

  const totalHoldingsScaled = valued.reduce((sum, u) => sum + u.totalScaled, 0n);
  const page = valued.slice(query.offset, query.offset + query.limit).map((v) => v.response);

  return {
    summary: {
      totalUsers: userStats.total,
      filteredUsers: valued.length,
      verifiedCount: userStats.kyc.verified,
      kycCounts: userStats.kyc,
      totalHoldingsUsd: toTwoDecimals(totalHoldingsScaled),
      totalHoldingsNgn: formatUsdInNgn(totalHoldingsScaled, usdNgnRate, toTwoDecimals),
      usdNgnRate: usdNgnRate === null ? null : exactPrice(usdNgnRate.scaled),
      pricesAsOf: priceSnapshot.asOf?.toISOString() ?? null,
      pricesStale: priceSnapshot.stale,
    },
    total: valued.length,
    limit: query.limit,
    offset: query.offset,
    users: page,
  };
};

const RECENT_TX_LIMIT = 20;

export const getAdminUserDetail = async (userId: string): Promise<AdminUserDetailResponse> => {
  const user = await findUserById(db, userId);
  if (!user) throw notFound('User not found');

  const [valuation, latestVerification, activity, invoiceRows, transferRows, offrampRows, priceSnapshot] =
    await Promise.all([
      getWalletValuation(userId),
      findLatestKycVerificationForUser(db, userId),
      getUserActivityCounts(db, userId),
      listInvoicesForUser(db, userId, { limit: RECENT_TX_LIMIT }),
      listTransfersForUser(db, userId, { limit: RECENT_TX_LIMIT }),
      listOfframpsForUser(db, userId, { limit: RECENT_TX_LIMIT }),
      getUsdPrices(),
    ]);

  const rate = valuation.usdNgnRate;
  const counterpartyIds = [
    ...new Set(
      transferRows.flatMap((t) => [t.senderUserId, t.recipientUserId].filter((id): id is string => Boolean(id))),
    ),
  ];
  const emailById = await findUserEmailsByIds(db, counterpartyIds);

  // Invoices settled internally by another Pila user also have a received internal transfer row with the same paymentHash.
  const internallySettledHashes = new Set(
    transferRows.flatMap((t) =>
      t.kind === 'internal' && t.recipientUserId === userId && t.fiberPaymentHash
        ? [t.fiberPaymentHash.toLowerCase()]
        : [],
    ),
  );

  const txItems: (AdminUserTransactionResponse & { sortTs: number })[] = [];

  for (const inv of invoiceRows) {
    if (inv.status === 'paid' && internallySettledHashes.has(inv.paymentHash.toLowerCase())) continue;
    const valueScaled = valueBalanceScaled(inv.amount, inv.asset, priceSnapshot.prices.get(inv.asset));
    const ts = inv.paidAt ?? inv.createdAt;
    txItems.push({
      id: `dep:${inv.id}`,
      kind: 'deposit',
      direction: 'in',
      status: inv.status,
      asset: inv.asset,
      amount: toDisplay(inv.amount, inv.asset),
      valueUsd: valueScaled === null ? null : toTwoDecimals(valueScaled),
      valueNgn: formatUsdInNgn(valueScaled, rate, toTwoDecimals),
      counterparty: inv.shortId ? `Link #${inv.shortId}` : 'Fiber invoice',
      reference: inv.paymentHash,
      createdAt: ts.toISOString(),
      sortTs: ts.getTime(),
    });
  }

  for (const trf of transferRows) {
    const isSent = trf.senderUserId === userId;
    const valueScaled = valueBalanceScaled(trf.amount, trf.asset, priceSnapshot.prices.get(trf.asset));
    const counterparty =
      trf.kind === 'internal'
        ? emailById.get(isSent ? (trf.recipientUserId ?? '') : trf.senderUserId) ?? 'Pila user'
        : trf.destination ?? 'Fiber network';
    txItems.push({
      id: `trf:${trf.id}`,
      kind: trf.kind === 'internal' ? 'internal_transfer' : 'external_transfer',
      direction: isSent ? 'out' : 'in',
      status: trf.status,
      asset: trf.asset,
      amount: toDisplay(trf.amount, trf.asset),
      valueUsd: valueScaled === null ? null : toTwoDecimals(valueScaled),
      valueNgn: formatUsdInNgn(valueScaled, rate, toTwoDecimals),
      counterparty,
      reference: trf.fiberPaymentHash ?? trf.id,
      createdAt: trf.createdAt.toISOString(),
      sortTs: trf.createdAt.getTime(),
    });
  }

  for (const off of offrampRows) {
    const valueScaled = valueBalanceScaled(off.amount, off.asset, priceSnapshot.prices.get(off.asset));
    txItems.push({
      id: `off:${off.id}`,
      kind: 'offramp',
      direction: 'out',
      status: off.status,
      asset: off.asset,
      amount: toDisplay(off.amount, off.asset),
      valueUsd: valueScaled === null ? null : toTwoDecimals(valueScaled),
      valueNgn: formatUsdInNgn(valueScaled, rate, toTwoDecimals),
      counterparty: `${off.destination.bankName} · ${off.destination.accountName}`,
      reference: off.reference,
      createdAt: off.createdAt.toISOString(),
      sortTs: off.createdAt.getTime(),
    });
  }

  txItems.sort((a, b) => b.sortTs - a.sortTs);
  const recentTransactions: AdminUserTransactionResponse[] = txItems
    .slice(0, RECENT_TX_LIMIT)
    .map(({ sortTs: _sortTs, ...item }) => item);

  return {
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      status: user.status,
      kycStatus: user.kycStatus,
      kycCompleted: user.kycStatus === 'verified',
      country: user.country,
      defaultCurrency: user.defaultCurrency,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    },
    kyc: {
      status: user.kycStatus,
      latestVerification: latestVerification
        ? {
            referenceId: latestVerification.referenceId,
            status: latestVerification.status,
            resultSummary: latestVerification.resultSummary ?? null,
            createdAt: latestVerification.createdAt.toISOString(),
            updatedAt: latestVerification.updatedAt.toISOString(),
          }
        : null,
    },
    portfolio: {
      totalUsd: toTwoDecimals(valuation.totalScaled),
      totalNgn: formatUsdInNgn(valuation.totalScaled, rate, toTwoDecimals),
      usdNgnRate: rate === null ? null : exactPrice(rate.scaled),
      usdNgnRateAsOf: rate?.asOf.toISOString() ?? null,
      complete: valuation.complete,
      pricesAsOf: valuation.pricesAsOf?.toISOString() ?? null,
      pricesStale: valuation.pricesStale,
      assets: valuation.assets.map((a) => ({
        asset: a.asset,
        amount: toDisplay(a.balance, a.asset),
        baseUnits: a.balance.toString(),
        priceUsd: a.priceScaled === null ? null : exactPrice(a.priceScaled),
        priceNgn: formatUsdInNgn(a.priceScaled, rate, exactPrice),
        priceSource: a.priceSource,
        valueUsd: a.valueScaled === null ? null : toTwoDecimals(a.valueScaled),
        valueNgn: formatUsdInNgn(a.valueScaled, rate, toTwoDecimals),
        sharePercent: computeSharePercent(a.valueScaled, valuation.totalScaled),
      })),
    },
    activity,
    recentTransactions,
  };
};

const toMutationResponse = (user: User): AdminUserMutationResponse => ({
  id: user.id,
  email: user.email,
  role: user.role,
  status: user.status,
  kycStatus: user.kycStatus,
  kycCompleted: user.kycStatus === 'verified',
  updatedAt: user.updatedAt.toISOString(),
});

export const adminUpdateUserKycStatus = async (
  adminUserId: string,
  targetUserId: string,
  kycStatus: AdminUpdatableKycStatus,
): Promise<AdminUserMutationResponse> => {
  const existing = await findUserById(db, targetUserId);
  if (!existing) throw notFound('User not found');

  const updated = await updateUserKycStatus(db, targetUserId, kycStatus);
  if (!updated) throw notFound('User not found');

  logger.info(
    {
      adminUserId,
      targetUserId,
      previousKycStatus: existing.kycStatus,
      nextKycStatus: updated.kycStatus,
    },
    'Admin updated user KYC status',
  );
  return toMutationResponse(updated);
};

export const adminUpdateUserRole = async (
  adminUserId: string,
  targetUserId: string,
  role: UserRole,
): Promise<AdminUserMutationResponse> => {
  if (adminUserId === targetUserId && role !== 'admin') {
    throw badRequest('You cannot remove your own admin role');
  }

  const existing = await findUserById(db, targetUserId);
  if (!existing) throw notFound('User not found');

  const updated = await updateUserRole(db, targetUserId, role);
  if (!updated) throw notFound('User not found');

  logger.info(
    {
      adminUserId,
      targetUserId,
      previousRole: existing.role,
      nextRole: updated.role,
    },
    'Admin updated user role',
  );
  return toMutationResponse(updated);
};
