import type { Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/authenticate.js';
import { toDisplay } from '../../utils/money.js';
import { exactPrice, formatUsdInNgn, toTwoDecimals } from '../../utils/valuation.js';
import { assetSchema, parse } from '../../utils/validation.js';
import type { UserLedgerEntry } from '../ledger/ledger.service.js';
import { getWalletBalances, getWalletTransactions, getWalletValuation } from './wallet.service.js';

const transactionsQuerySchema = z.object({
  asset: assetSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  before: z.iso.datetime({ offset: true }).optional(),
});

type Reference =
  | { kind: 'deposit'; paymentHash: string }
  | { kind: 'faucet'; claimId: string }
  | { kind: 'transfer'; transferId: string }
  | { kind: 'external_transfer'; transferId: string; phase: string }
  | { kind: 'offramp'; offrampId: string; phase: string }
  | { kind: 'other'; key: string };

const parseReference = (key: string): Reference => {
  const [prefix, id = '', phase = ''] = key.split(':');
  if (prefix === 'deposit') return { kind: 'deposit', paymentHash: id };
  if (prefix === 'faucet') return { kind: 'faucet', claimId: id };
  if (prefix === 'transfer') return { kind: 'transfer', transferId: id };
  if (prefix === 'ext') return { kind: 'external_transfer', transferId: id, phase };
  if (prefix === 'offramp') return { kind: 'offramp', offrampId: id, phase };
  return { kind: 'other', key };
};

const DESCRIPTIONS: Record<UserLedgerEntry['type'], { in: string; out: string }> = {
  deposit: { in: 'Deposit', out: 'Deposit' },
  faucet: { in: 'Testnet faucet claim', out: 'Testnet faucet claim' },
  internal_transfer: { in: 'Transfer received', out: 'Transfer sent' },
  external_transfer_reserve: { in: 'External payment', out: 'External payment (amount + max fee reserved)' },
  external_transfer_settle: { in: 'Unused fee reserve refunded', out: 'External payment settled' },
  external_transfer_reverse: {
    in: 'External payment failed, funds returned',
    out: 'External payment reversed',
  },
  fee: { in: 'Network fee', out: 'Network fee' },
  offramp_reserve: { in: 'Cash out', out: 'Cash out to bank' },
  offramp_settle: { in: 'Cash out completed', out: 'Cash out completed' },
  offramp_reverse: { in: 'Cash out failed, funds returned', out: 'Cash out reversed' },
};

export interface WalletTransactionResponse {
  id: string;
  transactionId: string;
  type: UserLedgerEntry['type'];
  direction: 'in' | 'out';
  description: string;
  asset: string;
  amount: string;
  baseUnits: string;
  reference: Reference;
  createdAt: string;
}

const toTransactionResponse = (entry: UserLedgerEntry): WalletTransactionResponse => {
  const direction = entry.direction === 'credit' ? 'in' : 'out';
  return {
    id: entry.entryId,
    transactionId: entry.transactionId,
    type: entry.type,
    direction,
    description: DESCRIPTIONS[entry.type][direction],
    asset: entry.asset,
    amount: toDisplay(entry.amount, entry.asset),
    baseUnits: entry.amount.toString(),
    reference: parseReference(entry.referenceKey),
    createdAt: entry.createdAt.toISOString(),
  };
};

export const getBalances = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const balances = await getWalletBalances(userId);
  res.json({
    balances: balances.map(({ asset, balance }) => ({
      asset,
      amount: toDisplay(balance, asset),
      baseUnits: balance.toString(),
    })),
  });
};

export const getTransactions = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const query = parse(transactionsQuerySchema, req.query);
  const entries = await getWalletTransactions(userId, {
    asset: query.asset,
    limit: query.limit,
    before: query.before ? new Date(query.before) : undefined,
  });
  const transactions = entries.map(toTransactionResponse);
  res.json({ transactions, nextBefore: transactions.at(-1)?.createdAt ?? null });
};

export const getTotal = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const valuation = await getWalletValuation(userId);
  const rate = valuation.usdNgnRate;
  res.json({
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
    })),
  });
};
