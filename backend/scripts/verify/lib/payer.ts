import { z } from 'zod';
import { getAsset, type AssetSymbol, type Script } from '../../../src/config/assets.js';
import { fromHex, toHex } from '../../../src/utils/money.js';
import { env } from './env.js';

export class PayerRpcError extends Error {
  constructor(
    readonly method: string,
    message: string,
  ) {
    super(`payer ${method}: ${message}`);
    this.name = 'PayerRpcError';
  }
}

const hexBigint = z
  .string()
  .regex(/^0x[0-9a-fA-F]+$/)
  .transform((value) => fromHex(value));

const rpcScriptSchema = z.object({ code_hash: z.string(), hash_type: z.string(), args: z.string() });

const envelopeSchema = z.union([
  z.object({ result: z.unknown() }),
  z.object({ error: z.object({ code: z.number(), message: z.string() }) }),
]);

const payerUrl = (): string => {
  const url = env().PAYER_FIBER_RPC_URL;
  if (url === undefined) throw new Error('PAYER_FIBER_RPC_URL is not set');
  return url;
};

export const payerConfigured = (): boolean => env().PAYER_FIBER_RPC_URL !== undefined;

const rpc = async <T extends z.ZodType>(
  method: string,
  params: unknown[],
  schema: T,
): Promise<z.infer<T>> => {
  let response: Response;
  try {
    response = await fetch(payerUrl(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (err) {
    throw new PayerRpcError(method, err instanceof Error ? err.message : 'request failed');
  }
  const envelope = envelopeSchema.safeParse(await response.json().catch(() => undefined));
  if (!envelope.success) throw new PayerRpcError(method, `unexpected HTTP ${response.status} response`);
  if ('error' in envelope.data) throw new PayerRpcError(method, envelope.data.error.message);
  const result = schema.safeParse(envelope.data.result);
  if (!result.success) throw new PayerRpcError(method, `unexpected result: ${result.error.message}`);
  return result.data;
};

const udtParam = (asset: AssetSymbol): { udt_type_script?: z.infer<typeof rpcScriptSchema> } => {
  const script = getAsset(asset).udtTypeScript;
  return script
    ? { udt_type_script: { code_hash: script.codeHash, hash_type: script.hashType, args: script.args } }
    : {};
};

export interface PayerInvoice {
  invoice: string;
  paymentHash: string;
}

export const payerNewInvoice = async (input: {
  asset: AssetSymbol;
  amount: bigint;
  expirySeconds: number;
  description: string;
}): Promise<PayerInvoice> => {
  const result = await rpc(
    'new_invoice',
    [
      {
        amount: toHex(input.amount),
        currency: 'Fibt',
        description: input.description,
        expiry: toHex(BigInt(input.expirySeconds)),
        ...udtParam(input.asset),
      },
    ],
    z.object({
      invoice_address: z.string().min(1),
      invoice: z.object({ data: z.object({ payment_hash: z.string() }) }),
    }),
  );
  return { invoice: result.invoice_address, paymentHash: result.invoice.data.payment_hash.toLowerCase() };
};

export const payerCancelInvoice = async (paymentHash: string): Promise<string> => {
  const result = await rpc(
    'cancel_invoice',
    [{ payment_hash: paymentHash }],
    z.object({ status: z.string() }),
  );
  return result.status;
};

export const payerInvoiceStatus = async (paymentHash: string): Promise<string> => {
  const result = await rpc('get_invoice', [{ payment_hash: paymentHash }], z.object({ status: z.string() }));
  return result.status;
};

const attrsSchema = z.array(z.record(z.string(), z.unknown()));

/** Our node's pubkey is the payee of any invoice it issued; parse_invoice works offline on any node. */
export const payerParsePayee = async (invoice: string): Promise<string | undefined> => {
  const result = await rpc(
    'parse_invoice',
    [{ invoice }],
    z.object({ invoice: z.object({ data: z.object({ attrs: attrsSchema }) }) }),
  );
  const payee = result.invoice.data.attrs.find((item) => 'payee_public_key' in item)?.payee_public_key;
  return typeof payee === 'string' ? payee.replace(/^0x/i, '').toLowerCase() : undefined;
};

const paymentSchema = z.object({
  payment_hash: z.string(),
  status: z.enum(['Created', 'Inflight', 'Success', 'Failed']),
  fee: hexBigint,
  failed_error: z.string().nullish(),
});

export interface PayerPayment {
  paymentHash: string;
  status: z.infer<typeof paymentSchema>['status'];
  fee: bigint;
  failedError: string | null;
}

const toPayment = (payment: z.infer<typeof paymentSchema>): PayerPayment => ({
  paymentHash: payment.payment_hash.toLowerCase(),
  status: payment.status,
  fee: payment.fee,
  failedError: payment.failed_error ?? null,
});

export const payerSendPayment = async (invoice: string, timeoutSeconds = 120): Promise<PayerPayment> =>
  toPayment(await rpc('send_payment', [{ invoice, timeout: toHex(BigInt(timeoutSeconds)) }], paymentSchema));

export const payerGetPayment = async (paymentHash: string): Promise<PayerPayment> =>
  toPayment(await rpc('get_payment', [{ payment_hash: paymentHash }], paymentSchema));

const channelsSchema = z.object({
  channels: z.array(
    z.object({
      pubkey: z.string(),
      funding_udt_type_script: rpcScriptSchema.nullish(),
      state: z.object({ state_name: z.string() }),
      local_balance: hexBigint,
    }),
  ),
});

const sameScript = (script: Script, rpcScript: z.infer<typeof rpcScriptSchema>): boolean =>
  script.codeHash.toLowerCase() === rpcScript.code_hash.toLowerCase() &&
  script.hashType === rpcScript.hash_type &&
  script.args.toLowerCase() === rpcScript.args.toLowerCase();

/** Σ local_balance of the payer's ready channels in this asset (an upper bound on what it can send). */
export const payerOutbound = async (asset: AssetSymbol): Promise<bigint> => {
  const { channels } = await rpc('list_channels', [{}], channelsSchema);
  const script = getAsset(asset).udtTypeScript;
  return channels
    .filter((channel) => channel.state.state_name === 'ChannelReady')
    .filter((channel) => {
      const funding = channel.funding_udt_type_script ?? null;
      return script === null ? funding === null : funding !== null && sameScript(script, funding);
    })
    .reduce((sum, channel) => sum + channel.local_balance, 0n);
};
