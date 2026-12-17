import { z } from 'zod';
import { isAssetSymbol, type AssetSymbol } from '../../../src/config/assets.js';
import { stableStringify } from '../../../src/utils/hash.js';
import { toBaseUnits, toDisplay } from '../../../src/utils/money.js';
import { check } from './assert.js';
import { api, errorCode, type ApiResponse } from './http.js';

export const assetsSchema = z.object({
  assets: z.array(
    z.object({ symbol: z.string(), name: z.string(), kind: z.enum(['native', 'udt']), decimals: z.number() }),
  ),
});

export const balancesSchema = z.object({
  balances: z.array(z.object({ asset: z.string(), amount: z.string(), baseUnits: z.string() })),
});

export const depositSchema = z.object({
  id: z.uuid(),
  asset: z.string(),
  amount: z.string(),
  status: z.enum(['open', 'paid', 'expired', 'cancelled']),
  invoice: z.string(),
  paymentHash: z.string(),
  shortId: z.string().nullable(),
  expiresAt: z.string(),
  paidAt: z.string().nullable(),
  createdAt: z.string(),
});
export type DepositView = z.infer<typeof depositSchema>;

export const createdDepositSchema = depositSchema.extend({ qrData: z.string() });

export const transferSchema = z.object({
  id: z.uuid(),
  kind: z.enum(['internal', 'external', 'onchain']),
  direction: z.enum(['sent', 'received']),
  status: z.enum(['pending', 'succeeded', 'failed']),
  asset: z.string(),
  amount: z.string(),
  fee: z.string(),
  feeReserve: z.string(),
  senderUserId: z.string(),
  recipientUserId: z.string().nullable(),
  destination: z.string().nullable(),
  txHash: z.string().nullable(),
  paymentHash: z.string().nullable(),
  failureReason: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type TransferView = z.infer<typeof transferSchema>;

export const l1AddressSchema = z.object({
  address: z.string().startsWith('ckt1'),
  network: z.literal('testnet'),
  requiredConfirmations: z.number().int().positive(),
  qrData: z.string().startsWith('data:image/png;base64,'),
});

export const l1DepositSchema = z.object({
  id: z.uuid(),
  asset: z.string(),
  amount: z.string(),
  status: z.enum(['pending', 'credited']),
  txHash: z.string(),
  outputIndex: z.number().int(),
  blockNumber: z.number().int(),
  requiredConfirmations: z.number().int(),
  creditedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type L1DepositView = z.infer<typeof l1DepositSchema>;

export const l1DepositsSchema = z.object({ deposits: z.array(l1DepositSchema) });

export const onchainPreviewSchema = z.object({
  asset: z.string(),
  address: z.string(),
  internal: z.boolean(),
  minAmount: z.string().nullable(),
  fee: z.string().nullable(),
  payable: z.boolean(),
  problem: z.string().nullable(),
});

export const walletTransactionsSchema = z.object({
  transactions: z.array(
    z.object({
      id: z.string(),
      transactionId: z.string(),
      type: z.string(),
      direction: z.enum(['in', 'out']),
      asset: z.string(),
      amount: z.string(),
      baseUnits: z.string(),
      reference: z.unknown(),
      createdAt: z.string(),
    }),
  ),
  nextBefore: z.string().nullable(),
});

/** Parses a response body, recording a failed check when the shape is wrong. */
export const shape = <T extends z.ZodType>(
  name: string,
  schema: T,
  res: ApiResponse,
): z.infer<T> | undefined => {
  const parsed = schema.safeParse(res.body);
  if (parsed.success) return parsed.data;
  check(`${name}: response shape`, false, { issues: parsed.error.issues.slice(0, 5), body: res.body });
  return undefined;
};

/** Like shape() but for values a script cannot continue without. */
export const require200 = <T extends z.ZodType>(what: string, schema: T, res: ApiResponse): z.infer<T> => {
  const parsed = schema.safeParse(res.body);
  if (res.status === 200 && parsed.success) return parsed.data;
  throw new Error(`${what}: HTTP ${res.status} ${errorCode(res) ?? ''} (unexpected response)`.trim());
};

export const asAsset = (symbol: string): AssetSymbol => {
  if (!isAssetSymbol(symbol)) throw new Error(`Unknown asset ${symbol}`);
  return symbol;
};

export const units = (display: string, asset: AssetSymbol): bigint => toBaseUnits(display, asset);

export const listAssets = async (): Promise<z.infer<typeof assetsSchema>['assets']> =>
  require200('GET /v1/assets', assetsSchema, await api('GET', '/v1/assets')).assets;

export const getBalances = async (token: string): Promise<Map<string, bigint>> => {
  const { balances } = require200(
    'GET /v1/wallet/balances',
    balancesSchema,
    await api('GET', '/v1/wallet/balances', { token }),
  );
  return new Map(balances.map((row) => [row.asset, BigInt(row.baseUnits)]));
};

export const getBalance = async (token: string, asset: AssetSymbol): Promise<bigint> =>
  (await getBalances(token)).get(asset) ?? 0n;

export const getTransfer = async (token: string, id: string): Promise<TransferView> =>
  require200(`GET /v1/transfers/${id}`, transferSchema, await api('GET', `/v1/transfers/${id}`, { token }));

export const getDeposit = async (token: string, id: string): Promise<DepositView> =>
  require200(`GET /v1/deposits/${id}`, depositSchema, await api('GET', `/v1/deposits/${id}`, { token }));

export const display = (baseUnits: bigint, asset: AssetSymbol): string => toDisplay(baseUnits, asset);

/** jsonb storage reorders keys, so replayed bodies are compared by stable serialization. */
export const sameJson = (a: unknown, b: unknown): boolean => stableStringify(a) === stableStringify(b);

const recipientCommon = {
  id: z.uuid(),
  nickname: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
};
const bankBase = { accountHolderName: z.string(), bankName: z.string(), accountNumber: z.string() };

export const recipientSchema = z.discriminatedUnion('country', [
  z.strictObject({
    ...recipientCommon,
    country: z.literal('NG'),
    currency: z.literal('NGN'),
    bankDetails: z.strictObject({ ...bankBase, bankCode: z.string() }),
  }),
  z.strictObject({
    ...recipientCommon,
    country: z.literal('US'),
    currency: z.literal('USD'),
    bankDetails: z.strictObject({
      ...bankBase,
      holderType: z.enum(['individual', 'business']),
      email: z.string().nullable(),
      ach: z
        .strictObject({ routingNumber: z.string(), accountType: z.enum(['checking', 'savings']) })
        .nullable(),
      wire: z.strictObject({ routingNumber: z.string() }).nullable(),
      address: z
        .strictObject({
          line1: z.string(),
          line2: z.string().nullable(),
          city: z.string(),
          state: z.string(),
          postalCode: z.string(),
        })
        .nullable(),
    }),
  }),
]);
export type RecipientView = z.infer<typeof recipientSchema>;
