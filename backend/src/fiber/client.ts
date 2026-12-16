import { z } from 'zod';
import {
  ASSET_SYMBOLS,
  assetForUdtScript,
  getAsset,
  scriptsEqual,
  type AssetSymbol,
  type HexString,
  type Script,
} from '../config/assets.js';
import { config } from '../config/index.js';
import { AppError } from '../utils/errors.js';
import { fromHex, toHex } from '../utils/money.js';

const TESTNET_GENESIS_HASH = '0x10639e0895502b5688a6be8cf69460d76541bfa4821629d86d62ba0aae3f9606';
const RPC_TIMEOUT_MS = 15_000;

/**
 * How sure we are that the node did NOT act on the request. Money code may only roll back
 * a send when the outcome is `rejected` (node answered with an error) or `not_sent`
 * (connection refused before the request left); `unknown` means the node may have acted.
 */
export type FiberFailureOutcome = 'rejected' | 'not_sent' | 'unknown';

export class FiberError extends AppError {
  constructor(
    readonly method: string,
    readonly outcome: FiberFailureOutcome,
    readonly rpcMessage: string,
  ) {
    super(502, 'UPSTREAM_ERROR', `Fiber node ${method} failed: ${rpcMessage}`);
    this.name = 'FiberError';
  }
}

export const isFiberError = (err: unknown): err is FiberError => err instanceof FiberError;

export const fiberRejected = (err: unknown, pattern: RegExp): boolean =>
  isFiberError(err) && err.outcome === 'rejected' && pattern.test(err.rpcMessage);

const hexSchema = z.string().regex(/^0x[0-9a-fA-F]+$/, 'hex');
const hashSchema = z.string().regex(/^0x[0-9a-fA-F]{64}$/, 'hash256');
const hexBigint = hexSchema.transform((value) => fromHex(value));
const pubkeySchema = z
  .string()
  .regex(/^(0x)?0[23][0-9a-fA-F]{64}$/, 'pubkey')
  .transform((value) => normalizePubkey(value));

const rpcScriptSchema = z.object({
  code_hash: hashSchema,
  hash_type: z.enum(['type', 'data', 'data1', 'data2']),
  args: z.string().regex(/^0x([0-9a-fA-F]{2})*$/),
});
type RpcScript = z.infer<typeof rpcScriptSchema>;

const rpcResponseSchema = z.union([
  z.object({ jsonrpc: z.literal('2.0'), result: z.unknown() }),
  z.object({ jsonrpc: z.literal('2.0'), error: z.object({ code: z.number(), message: z.string() }) }),
]);

export const normalizePubkey = (pubkey: string): string => pubkey.replace(/^0x/i, '').toLowerCase();

const toRpcScript = (script: Script): RpcScript => ({
  code_hash: script.codeHash,
  hash_type: script.hashType,
  args: script.args,
});

const fromRpcScript = (script: RpcScript): Script => ({
  codeHash: script.code_hash as HexString,
  hashType: script.hash_type,
  args: script.args as HexString,
});

const transportOutcome = (err: unknown): FiberFailureOutcome => {
  const cause = err instanceof Error && err.cause instanceof Error ? err.cause : undefined;
  const code = cause && 'code' in cause ? cause.code : undefined;
  return code === 'ECONNREFUSED' || code === 'ENOTFOUND' ? 'not_sent' : 'unknown';
};

const call = async <T extends z.ZodType>(
  method: string,
  params: unknown[],
  schema: T,
): Promise<z.infer<T>> => {
  let response: Response;
  try {
    response = await fetch(config.fiber.rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params }),
      signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'request failed';
    throw new FiberError(method, transportOutcome(err), reason);
  }

  const raw: unknown = await response.json().catch(() => undefined);
  const envelope = rpcResponseSchema.safeParse(raw);
  if (!envelope.success)
    throw new FiberError(method, 'unknown', `unexpected HTTP ${response.status} response`);
  if ('error' in envelope.data) throw new FiberError(method, 'rejected', envelope.data.error.message);

  const result = schema.safeParse(envelope.data.result);
  if (!result.success)
    throw new FiberError(method, 'unknown', `unexpected result shape: ${result.error.message}`);
  return result.data;
};

const HASH_TYPES: Record<number, Script['hashType']> = { 0: 'data', 1: 'type', 2: 'data1', 4: 'data2' };

/** Invoice `udt_script` attrs are a molecule-encoded CKB `Script` table, not JSON. */
const decodeMoleculeScript = (hex: string): Script => {
  const bytes = Buffer.from(hex.replace(/^0x/, ''), 'hex');
  const invalid = new FiberError('parse_invoice', 'unknown', 'malformed udt_script attribute');
  if (bytes.length < 16 || bytes.readUInt32LE(0) !== bytes.length) throw invalid;
  const [codeHashAt, hashTypeAt, argsAt] = [
    bytes.readUInt32LE(4),
    bytes.readUInt32LE(8),
    bytes.readUInt32LE(12),
  ];
  if (codeHashAt !== 16 || hashTypeAt !== 48 || argsAt !== 49 || bytes.length < 53) throw invalid;
  const hashType = HASH_TYPES[bytes[hashTypeAt] ?? -1];
  const argsLength = bytes.readUInt32LE(argsAt);
  if (!hashType || argsAt + 4 + argsLength !== bytes.length) throw invalid;
  return {
    codeHash: `0x${bytes.subarray(codeHashAt, hashTypeAt).toString('hex')}`,
    hashType,
    args: `0x${bytes.subarray(argsAt + 4).toString('hex')}`,
  };
};

const rpcInvoiceSchema = z.object({
  currency: z.enum(['Fibb', 'Fibt', 'Fibd']),
  amount: hexBigint.nullish(),
  data: z.object({
    timestamp: hexBigint,
    payment_hash: hashSchema,
    attrs: z.array(z.record(z.string(), z.unknown())),
  }),
});

export interface FiberInvoice {
  currency: 'Fibb' | 'Fibt' | 'Fibd';
  amount: bigint | null;
  paymentHash: string;
  createdAt: Date;
  expiresAt: Date | null;
  payeePubkey: string | null;
  udtScript: Script | null;
  /** `null` when the invoice is for a UDT we do not support. */
  asset: AssetSymbol | null;
  description: string | null;
}

const attr = (attrs: Record<string, unknown>[], key: string): unknown =>
  attrs.find((item) => key in item)?.[key];

const toFiberInvoice = (invoice: z.infer<typeof rpcInvoiceSchema>): FiberInvoice => {
  const { attrs } = invoice.data;
  const expiry = hexSchema.safeParse(attr(attrs, 'expiry_time'));
  const payee = pubkeySchema.safeParse(attr(attrs, 'payee_public_key'));
  const udt = hexSchema.safeParse(attr(attrs, 'udt_script'));
  const udtScript = udt.success ? decodeMoleculeScript(udt.data) : null;
  const description = attr(attrs, 'description');
  const createdAtMs = invoice.data.timestamp;
  return {
    currency: invoice.currency,
    amount: invoice.amount ?? null,
    paymentHash: invoice.data.payment_hash.toLowerCase(),
    createdAt: new Date(Number(createdAtMs)),
    expiresAt: expiry.success ? new Date(Number(createdAtMs + fromHex(expiry.data) * 1000n)) : null,
    payeePubkey: payee.success ? payee.data : null,
    udtScript,
    asset: assetForUdtScript(udtScript),
    description: typeof description === 'string' && description.length > 0 ? description : null,
  };
};

const nodeInfoSchema = z.object({
  version: z.string(),
  pubkey: pubkeySchema,
  chain_hash: hashSchema,
  udt_cfg_infos: z.array(z.object({ name: z.string(), script: rpcScriptSchema })),
  default_funding_lock_script: rpcScriptSchema,
});

export interface NodeInfo {
  version: string;
  pubkey: string;
  chainHash: string;
  udtScripts: { name: string; script: Script }[];
  /** The lock of the node's on-chain wallet, which funds the channels it opens. */
  fundingLock: Script;
}

export const getNodeInfo = async (): Promise<NodeInfo> => {
  const info = await call('node_info', [], nodeInfoSchema);
  return {
    version: info.version,
    pubkey: info.pubkey,
    chainHash: info.chain_hash.toLowerCase(),
    udtScripts: info.udt_cfg_infos.map(({ name, script }) => ({ name, script: fromRpcScript(script) })),
    fundingLock: fromRpcScript(info.default_funding_lock_script),
  };
};

let ownPubkey: Promise<string> | undefined;

export const getOwnPubkey = (): Promise<string> => {
  ownPubkey ??= getNodeInfo()
    .then((info) => info.pubkey)
    .catch((err: unknown) => {
      ownPubkey = undefined;
      throw err;
    });
  return ownPubkey;
};

export const assertNodeReady = async (): Promise<{ pubkey: string; version: string }> => {
  const network: string = config.fiber.network;
  if (network !== 'testnet')
    throw new Error(`Unsupported FIBER_NETWORK ${network}; only testnet is supported`);
  const info = await getNodeInfo();
  if (info.chainHash !== TESTNET_GENESIS_HASH) {
    throw new Error(`Fiber node chain_hash ${info.chainHash} is not CKB testnet (${TESTNET_GENESIS_HASH})`);
  }
  const missing = ASSET_SYMBOLS.filter((symbol) => {
    const script = getAsset(symbol).udtTypeScript;
    return script !== null && !info.udtScripts.some((udt) => scriptsEqual(udt.script, script));
  });
  if (missing.length > 0) {
    throw new Error(
      `Fiber node udt_whitelist is missing ${missing.join(', ')}; add them to ckb.udt_whitelist`,
    );
  }
  return { pubkey: info.pubkey, version: info.version };
};

const listChannelsSchema = z.object({
  channels: z.array(
    z.object({
      funding_udt_type_script: rpcScriptSchema.nullish(),
      state: z.object({ state_name: z.string() }),
      local_balance: hexBigint,
    }),
  ),
});

export const getNodeBalances = async (): Promise<Record<AssetSymbol, bigint>> => {
  const { channels } = await call('list_channels', [{}], listChannelsSchema);
  const balances = Object.fromEntries(ASSET_SYMBOLS.map((symbol) => [symbol, 0n])) as Record<
    AssetSymbol,
    bigint
  >;
  for (const channel of channels) {
    if (channel.state.state_name !== 'ChannelReady') continue;
    const script = channel.funding_udt_type_script ? fromRpcScript(channel.funding_udt_type_script) : null;
    const asset = assetForUdtScript(script);
    if (asset) balances[asset] += channel.local_balance;
  }
  return balances;
};

const CHANNEL_OPENING_STATES = [
  'NegotiatingFunding',
  'CollaboratingFundingTx',
  'SigningCommitment',
  'AwaitingTxSignatures',
  'AwaitingChannelReady',
] as const;

const channelSchema = z.object({
  channel_id: hashSchema,
  pubkey: pubkeySchema,
  is_public: z.boolean(),
  is_acceptor: z.boolean().nullish(),
  funding_udt_type_script: rpcScriptSchema.nullish(),
  state: z.object({ state_name: z.string() }),
  local_balance: hexBigint,
  remote_balance: hexBigint,
  enabled: z.boolean().nullish(),
  created_at: hexBigint,
});

export type ChannelStatus = 'ready' | 'opening' | 'closing' | 'closed';

export interface FiberChannel {
  channelId: string;
  peerPubkey: string;
  isPublic: boolean;
  /** True when the peer opened it. */
  isAcceptor: boolean;
  /** Null for a UDT this app does not support. */
  asset: AssetSymbol | null;
  state: string;
  status: ChannelStatus;
  /** What we can send over it, in the asset's base units. */
  localBalance: bigint;
  /** What we can receive over it. */
  remoteBalance: bigint;
  enabled: boolean;
  createdAt: Date;
}

const channelStatus = (state: string): ChannelStatus => {
  if (state === 'ChannelReady') return 'ready';
  if (CHANNEL_OPENING_STATES.some((opening) => opening === state)) return 'opening';
  if (state === 'ShuttingDown') return 'closing';
  return 'closed';
};

/** Open and opening channels (closed ones are left out). */
export const listChannels = async (): Promise<FiberChannel[]> => {
  const { channels } = await call('list_channels', [{}], z.object({ channels: z.array(channelSchema) }));
  return channels.map((channel) => ({
    channelId: channel.channel_id,
    peerPubkey: channel.pubkey,
    isPublic: channel.is_public,
    isAcceptor: channel.is_acceptor ?? false,
    asset: assetForUdtScript(
      channel.funding_udt_type_script ? fromRpcScript(channel.funding_udt_type_script) : null,
    ),
    state: channel.state.state_name,
    status: channelStatus(channel.state.state_name),
    localBalance: channel.local_balance,
    remoteBalance: channel.remote_balance,
    enabled: channel.enabled ?? true,
    createdAt: new Date(Number(channel.created_at)),
  }));
};

const GRAPH_PAGE_SIZE = 500;
/** Stops a runaway scan if the node keeps returning full pages. */
const GRAPH_MAX_PAGES = 20;

const graphNodeSchema = z.object({
  pubkey: pubkeySchema,
  node_name: z.string().nullish(),
  version: z.string().nullish(),
  addresses: z.array(z.string()),
  timestamp: hexBigint,
  auto_accept_min_ckb_funding_amount: hexBigint.nullish(),
  udt_cfg_infos: z
    .array(
      z.object({
        // Args may be exact bytes or a whitelist pattern such as "^0x6ff0…$"; matched in udtAssetOf.
        script: z.object({
          code_hash: hashSchema,
          hash_type: rpcScriptSchema.shape.hash_type,
          args: z.string(),
        }),
        auto_accept_amount: hexBigint.nullish(),
      }),
    )
    .nullish(),
});

const graphChannelSchema = z.object({
  node1: pubkeySchema,
  node2: pubkeySchema,
  udt_type_script: rpcScriptSchema.nullish(),
});

export interface GraphNode {
  pubkey: string;
  name: string;
  version: string;
  addresses: string[];
  announcedAt: Date;
  /**
   * Smallest channel, per asset, the node accepts without manual approval (base units).
   * An asset is missing when the node does not auto-accept channels in it.
   */
  autoAcceptMin: Partial<Record<AssetSymbol, bigint>>;
}

export interface NetworkGraph {
  nodes: GraphNode[];
  /** Public channels per node per asset, a rough measure of how well connected a node is. */
  channelCounts: Map<string, Partial<Record<AssetSymbol, number>>>;
}

const readPages = async <T extends z.ZodType>(method: string, item: T): Promise<z.infer<T>[]> => {
  const pageSchema = z.object({ last_cursor: z.string().nullish() }).catchall(z.unknown());
  const key = method === 'graph_nodes' ? 'nodes' : 'channels';
  const items: z.infer<T>[] = [];
  let after: string | null | undefined;
  for (let page = 0; page < GRAPH_MAX_PAGES; page += 1) {
    const params = { limit: toHex(BigInt(GRAPH_PAGE_SIZE)), ...(after ? { after } : {}) };
    const result = await call(method, [params], pageSchema);
    const raw = z.array(z.unknown()).parse(result[key] ?? []);
    // Gossip comes from strangers: one malformed announcement must not hide the rest of the graph.
    for (const entry of raw) {
      const parsed = item.safeParse(entry);
      if (parsed.success) items.push(parsed.data);
    }
    if (raw.length < GRAPH_PAGE_SIZE || !result.last_cursor) break;
    after = result.last_cursor;
  }
  return items;
};

/** Longest whitelist pattern we evaluate; announcements come from strangers. */
const MAX_ARGS_PATTERN_LENGTH = 200;

const argsMatch = (announced: string, ours: string): boolean => {
  if (!announced.startsWith('^')) return announced.toLowerCase() === ours.toLowerCase();
  if (announced.length > MAX_ARGS_PATTERN_LENGTH) return false;
  try {
    return new RegExp(announced, 'i').test(ours);
  } catch {
    return false;
  }
};

/** Which supported UDT an announced whitelist entry covers (exact args or a pattern). */
const udtAssetOf = (script: { code_hash: string; hash_type: string; args: string }): AssetSymbol | null =>
  ASSET_SYMBOLS.find((symbol) => {
    const udt = getAsset(symbol).udtTypeScript;
    return (
      udt !== null &&
      udt.codeHash.toLowerCase() === script.code_hash.toLowerCase() &&
      udt.hashType === script.hash_type &&
      argsMatch(script.args, udt.args)
    );
  }) ?? null;

const toGraphNode = (node: z.infer<typeof graphNodeSchema>): GraphNode => {
  const autoAcceptMin: Partial<Record<AssetSymbol, bigint>> = {};
  if (node.auto_accept_min_ckb_funding_amount != null)
    autoAcceptMin.CKB = node.auto_accept_min_ckb_funding_amount;
  for (const udt of node.udt_cfg_infos ?? []) {
    const asset = udtAssetOf(udt.script);
    if (asset && udt.auto_accept_amount != null) autoAcceptMin[asset] = udt.auto_accept_amount;
  }
  return {
    pubkey: node.pubkey,
    name: node.node_name ?? '',
    version: node.version ?? '',
    addresses: node.addresses,
    announcedAt: new Date(Number(node.timestamp)),
    autoAcceptMin,
  };
};

/** The node's gossip view of the public network: announced nodes and how many channels each has. */
export const getNetworkGraph = async (): Promise<NetworkGraph> => {
  const [nodes, channels] = await Promise.all([
    readPages('graph_nodes', graphNodeSchema),
    readPages('graph_channels', graphChannelSchema),
  ]);
  const channelCounts = new Map<string, Partial<Record<AssetSymbol, number>>>();
  for (const channel of channels) {
    const asset = assetForUdtScript(channel.udt_type_script ? fromRpcScript(channel.udt_type_script) : null);
    if (!asset) continue;
    for (const pubkey of [channel.node1, channel.node2]) {
      const counts = channelCounts.get(pubkey) ?? {};
      counts[asset] = (counts[asset] ?? 0) + 1;
      channelCounts.set(pubkey, counts);
    }
  }
  return { nodes: nodes.map(toGraphNode), channelCounts };
};

/** Pubkeys of the peers the node is connected to right now. */
export const listConnectedPeers = async (): Promise<Set<string>> => {
  const { peers } = await call(
    'list_peers',
    [],
    z.object({ peers: z.array(z.object({ pubkey: pubkeySchema })) }),
  );
  return new Set(peers.map((peer) => peer.pubkey));
};

/** Starts a connection (completes asynchronously). `save` makes the node redial it after restarts. */
export const connectPeer = async (address: string): Promise<void> => {
  await call('connect_peer', [{ address, save: true }], z.unknown());
};

/** Asks a connected peer to open a public channel funded from our on-chain wallet. */
export const openChannel = async (input: {
  peerPubkey: string;
  asset: AssetSymbol;
  fundingAmount: bigint;
}): Promise<string> => {
  const script = getAsset(input.asset).udtTypeScript;
  const { temporary_channel_id } = await call(
    'open_channel',
    [
      {
        pubkey: input.peerPubkey,
        funding_amount: toHex(input.fundingAmount),
        public: true,
        ...(script ? { funding_udt_type_script: toRpcScript(script) } : {}),
      },
    ],
    z.object({ temporary_channel_id: hashSchema }),
  );
  return temporary_channel_id;
};

/** Drops a channel that never got funded (only valid before the funding tx is signed). */
export const abandonChannel = async (channelId: string): Promise<void> => {
  await call('abandon_channel', [{ channel_id: channelId }], z.unknown());
};

const udtParam = (asset: AssetSymbol): { udt_type_script?: RpcScript } => {
  const script = getAsset(asset).udtTypeScript;
  return script ? { udt_type_script: toRpcScript(script) } : {};
};

const invoiceResultSchema = z.object({ invoice_address: z.string().min(1), invoice: rpcInvoiceSchema });

export interface NewInvoiceInput {
  asset: AssetSymbol;
  amount: bigint;
  description: string;
  expirySeconds: number;
}

export const newInvoice = async (
  input: NewInvoiceInput,
): Promise<{ invoiceAddress: string; invoice: FiberInvoice }> => {
  const result = await call(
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
    invoiceResultSchema,
  );
  return { invoiceAddress: result.invoice_address, invoice: toFiberInvoice(result.invoice) };
};

export type FiberInvoiceStatus = 'Open' | 'Received' | 'Paid' | 'Cancelled' | 'Expired';

const getInvoiceSchema = invoiceResultSchema.extend({
  status: z.enum(['Open', 'Received', 'Paid', 'Cancelled', 'Expired']),
});

export const getInvoice = async (
  paymentHash: string,
): Promise<{ status: FiberInvoiceStatus; invoice: FiberInvoice }> => {
  const result = await call('get_invoice', [{ payment_hash: paymentHash }], getInvoiceSchema);
  return { status: result.status, invoice: toFiberInvoice(result.invoice) };
};

/** Cancels an Open invoice so it can no longer be paid; the node rejects it if it is Paid, Received or Cancelled. */
export const cancelInvoice = async (paymentHash: string): Promise<FiberInvoiceStatus> => {
  const result = await call('cancel_invoice', [{ payment_hash: paymentHash }], getInvoiceSchema);
  return result.status;
};

export const parseInvoice = async (invoice: string): Promise<FiberInvoice> => {
  const result = await call('parse_invoice', [{ invoice }], z.object({ invoice: rpcInvoiceSchema }));
  return toFiberInvoice(result.invoice);
};

export type FiberPaymentStatus = 'Created' | 'Inflight' | 'Success' | 'Failed';

const paymentSchema = z.object({
  payment_hash: hashSchema,
  status: z.enum(['Created', 'Inflight', 'Success', 'Failed']),
  fee: hexBigint,
  failed_error: z.string().nullish(),
  created_at: hexBigint,
  last_updated_at: hexBigint,
});

export interface FiberPayment {
  paymentHash: string;
  status: FiberPaymentStatus;
  fee: bigint;
  failedError: string | null;
  createdAt: Date;
  lastUpdatedAt: Date;
}

const toFiberPayment = (payment: z.infer<typeof paymentSchema>): FiberPayment => ({
  paymentHash: payment.payment_hash.toLowerCase(),
  status: payment.status,
  fee: payment.fee,
  failedError: payment.failed_error ?? null,
  createdAt: new Date(Number(payment.created_at)),
  lastUpdatedAt: new Date(Number(payment.last_updated_at)),
});

export type SendPaymentTarget =
  { invoice: string } | { targetPubkey: string; amount: bigint; asset: AssetSymbol };

export interface SendPaymentInput {
  target: SendPaymentTarget;
  /** In the payment asset's base units. */
  maxFeeAmount: bigint;
  maxFeeRatePerThousand: number;
  timeoutSeconds: number;
}

const targetParams = (target: SendPaymentTarget): Record<string, unknown> =>
  'invoice' in target
    ? { invoice: target.invoice }
    : {
        target_pubkey: target.targetPubkey,
        amount: toHex(target.amount),
        keysend: true,
        ...udtParam(target.asset),
      };

const paymentParams = (input: SendPaymentInput): Record<string, unknown> => ({
  ...targetParams(input.target),
  max_fee_amount: toHex(input.maxFeeAmount),
  max_fee_rate: toHex(BigInt(input.maxFeeRatePerThousand)),
  timeout: toHex(BigInt(input.timeoutSeconds)),
});

export const sendPayment = async (input: SendPaymentInput): Promise<FiberPayment> => {
  const result = await call('send_payment', [paymentParams(input)], paymentSchema);
  return toFiberPayment(result);
};

/** The node's answer when it has no usable channel path (or not enough liquidity) to the payee. */
export const isNoRoute = (err: unknown): boolean =>
  fiberRejected(err, /failed to build route|no path found/i);

/**
 * Asks the node to find a route without sending (send_payment dry_run: no session, no funds move).
 * Resolves with the node's reason when no route exists; null when one does or the check itself failed,
 * so a flaky probe never blocks a payment the real send could make.
 */
export const findNoRouteReason = async (input: SendPaymentInput): Promise<string | null> => {
  try {
    await call('send_payment', [{ ...paymentParams(input), dry_run: true }], paymentSchema);
    return null;
  } catch (err) {
    return isFiberError(err) && isNoRoute(err) ? err.rpcMessage : null;
  }
};

export const isPaymentNotFound = (err: unknown): boolean => fiberRejected(err, /payment session not found/i);

export const getPayment = async (paymentHash: string): Promise<FiberPayment> =>
  toFiberPayment(await call('get_payment', [{ payment_hash: paymentHash }], paymentSchema));
