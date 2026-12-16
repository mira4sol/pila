import type { Request, Response } from 'express';
import { requireAuth } from '../../middleware/authenticate.js';
import { formatMinorUnits, formatScaled, toBaseUnits, toDisplay } from '../../utils/money.js';
import { parse } from '../../utils/validation.js';
import { PRICE_DECIMALS } from '../prices/prices.service.js';
import { listOfframpsQuerySchema, offrampIdParamsSchema, offrampRequestSchema } from './offramps.schemas.js';
import {
  createOfframp,
  getOfframpForUser,
  listOfframps,
  ngnValueKoboOf,
  quoteOfframp,
  type Offramp,
  type OfframpInput,
  type OfframpQuote,
} from './offramps.service.js';

const pricing = (
  q: Pick<
    OfframpQuote,
    | 'asset'
    | 'amount'
    | 'rail'
    | 'fiatCurrency'
    | 'fiatAmount'
    | 'usdValueCents'
    | 'assetUsdRate'
    | 'usdNgnRate'
  >,
  ngnValueKobo: bigint | null,
) => ({
  asset: q.asset,
  amount: toDisplay(q.amount, q.asset),
  rail: q.rail,
  fiat: { currency: q.fiatCurrency, amount: formatMinorUnits(q.fiatAmount) },
  usdValue: formatMinorUnits(q.usdValueCents),
  /** What the sale is worth in naira, for every payout (a USD payout shows it for reference). */
  ngnValue: ngnValueKobo === null ? null : formatMinorUnits(ngnValueKobo),
  rates: {
    assetUsd: formatScaled(q.assetUsdRate, PRICE_DECIMALS),
    usdNgn: q.usdNgnRate === null ? null : formatScaled(q.usdNgnRate, PRICE_DECIMALS),
  },
});

const toOfframpResponse = (o: Offramp) => ({
  id: o.id,
  status: o.status,
  ...pricing(o, ngnValueKoboOf(o)),
  recipient: {
    id: o.recipientId,
    nickname: o.destination.nickname,
    country: o.destination.country,
    accountName: o.destination.accountName,
    accountNumber: o.destination.accountNumber,
    bankName: o.destination.bankName,
    bankCode: o.destination.bankCode,
    routingNumber: o.destination.routingNumber,
  },
  reference: o.reference,
  providerStatus: o.providerStatus,
  failureReason: o.failureReason,
  createdAt: o.createdAt.toISOString(),
  updatedAt: o.updatedAt.toISOString(),
  completedAt: o.completedAt?.toISOString() ?? null,
});

export type OfframpResponse = ReturnType<typeof toOfframpResponse>;

const parseRequest = (req: Request): OfframpInput => {
  const { asset, amount, usdAmount, recipientId, rail } = parse(offrampRequestSchema, req.body);
  const common = { asset, recipientId, rail };
  if (amount !== undefined) return { ...common, amount: toBaseUnits(amount, asset) };
  // The schema guarantees exactly one of amount / usdAmount, at most 2 decimals.
  const [dollars = '0', cents = ''] = (usdAmount ?? '0').split('.');
  return { ...common, usdCents: BigInt(dollars) * 100n + BigInt(cents.padEnd(2, '0')) };
};

/** Indicative only: the rate is fixed when the cash out is created. */
export const postQuote = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const { quote, recipient } = await quoteOfframp(userId, parseRequest(req));
  res.json({
    ...pricing(quote, quote.ngnValueKobo),
    minimumUsd: formatMinorUnits(quote.minUsdCents),
    recipient: { id: recipient.id, nickname: recipient.nickname, country: recipient.country },
  });
};

/** 202: the payout is in flight; poll GET /v1/offramps/:id until completed or failed. */
export const postOfframp = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const offramp = await createOfframp(userId, parseRequest(req));
  res
    .status(offramp.status === 'pending' || offramp.status === 'processing' ? 202 : 201)
    .json(toOfframpResponse(offramp));
};

export const getOfframp = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const { id } = parse(offrampIdParamsSchema, req.params);
  res.json(toOfframpResponse(await getOfframpForUser(userId, id)));
};

export const getOfframps = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const query = parse(listOfframpsQuerySchema, req.query);
  const offramps = await listOfframps(userId, {
    limit: query.limit,
    before: query.before ? new Date(query.before) : undefined,
  });
  res.json({ offramps: offramps.map(toOfframpResponse) });
};
