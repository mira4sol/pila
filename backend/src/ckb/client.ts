import { z } from 'zod';
import {
  ASSET_SYMBOLS,
  assetForUdtScript,
  type AssetSymbol,
  type HexString,
  type Script,
} from '../config/assets.js';
import { config } from '../config/index.js';

const RPC_TIMEOUT_MS = 20_000;
const PAGE_SIZE = 100;
/** Stops a runaway scan; the node's funding wallet holds a handful of cells. */
const MAX_PAGES = 20;

const hexSchema = z.custom<HexString>((value) => typeof value === 'string' && /^0x[0-9a-fA-F]*$/.test(value));

const rpcScriptSchema = z.object({
  code_hash: hexSchema,
  hash_type: z.enum(['type', 'data', 'data1', 'data2']),
  args: hexSchema,
});

const cellsSchema = z.object({
  last_cursor: z.string(),
  objects: z.array(
    z.object({
      output: z.object({ capacity: z.string(), type: rpcScriptSchema.nullish() }),
      output_data: z.string().nullish(),
    }),
  ),
});

const responseSchema = z.union([
  z.object({ result: z.unknown() }),
  z.object({ error: z.object({ message: z.string() }) }),
]);

/** Read-only calls to the CKB (L1) node and its indexer. Signing and sending live in ckb/wallet.ts. */
const call = async <T extends z.ZodType>(
  method: string,
  params: unknown[],
  schema: T,
): Promise<z.infer<T>> => {
  const response = await fetch(config.ckb.rpcUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params }),
    signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
  });
  const envelope = responseSchema.parse(await response.json());
  if ('error' in envelope) throw new Error(`CKB ${method} failed: ${envelope.error.message}`);
  return schema.parse(envelope.result);
};

/** xUDT/sUDT cell data starts with the amount as a u128, little endian. */
export const udtAmount = (data: string | null | undefined): bigint => {
  const hex = (data ?? '0x').replace(/^0x/, '');
  if (hex.length < 32) return 0n;
  return Buffer.from(hex.slice(0, 32), 'hex').reduceRight((sum, byte) => (sum << 8n) + BigInt(byte), 0n);
};

export interface OnChainBalances {
  /** Shannons in plain cells (no type, no data): what can fund channels and pay fees. */
  freeCkb: bigint;
  /** UDT base units held in UDT cells, per asset. CKB is the same as freeCkb. */
  assets: Record<AssetSymbol, bigint>;
}

/** Everything the given lock (the Fiber node's funding lock) holds on chain. */
export const getLockBalances = async (lock: Script): Promise<OnChainBalances> => {
  const assets = Object.fromEntries(ASSET_SYMBOLS.map((symbol) => [symbol, 0n])) as Record<
    AssetSymbol,
    bigint
  >;
  let freeCkb = 0n;
  let cursor: string | null = null;
  const searchKey = {
    script: { code_hash: lock.codeHash, hash_type: lock.hashType, args: lock.args },
    script_type: 'lock',
  };
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const params: unknown[] = [searchKey, 'asc', `0x${PAGE_SIZE.toString(16)}`];
    if (cursor) params.push(cursor);
    const { objects, last_cursor } = await call('get_cells', params, cellsSchema);
    for (const { output, output_data } of objects) {
      const type = output.type;
      if (!type) {
        if (!output_data || output_data === '0x') freeCkb += BigInt(output.capacity);
        continue;
      }
      const asset = assetForUdtScript({
        codeHash: type.code_hash,
        hashType: type.hash_type,
        args: type.args,
      });
      if (asset && asset !== 'CKB') assets[asset] += udtAmount(output_data);
    }
    if (objects.length < PAGE_SIZE) break;
    cursor = last_cursor;
  }
  assets.CKB = freeCkb;
  return { freeCkb, assets };
};

const liveCellsSchema = z.object({
  last_cursor: z.string(),
  objects: z.array(
    z.object({
      block_number: hexSchema,
      out_point: z.object({ tx_hash: hexSchema, index: hexSchema }),
      output: z.object({ capacity: hexSchema, lock: rpcScriptSchema, type: rpcScriptSchema.nullish() }),
      output_data: hexSchema.nullish(),
    }),
  ),
});

export interface LiveCell {
  txHash: HexString;
  index: number;
  blockNumber: number;
  /** Shannons. */
  capacity: bigint;
  type: Script | null;
  data: HexString;
}

/** Every live (committed, unspent) cell under `lock`, oldest first, with the block it was created in. */
export const listLiveCells = async (lock: Script, maxPages = MAX_PAGES): Promise<LiveCell[]> => {
  const cells: LiveCell[] = [];
  let cursor: string | null = null;
  const searchKey = {
    script: { code_hash: lock.codeHash, hash_type: lock.hashType, args: lock.args },
    script_type: 'lock',
    script_search_mode: 'exact',
  };
  for (let page = 0; page < maxPages; page += 1) {
    const params: unknown[] = [searchKey, 'asc', `0x${PAGE_SIZE.toString(16)}`];
    if (cursor) params.push(cursor);
    const { objects, last_cursor } = await call('get_cells', params, liveCellsSchema);
    for (const { block_number, out_point, output, output_data } of objects) {
      cells.push({
        txHash: out_point.tx_hash.toLowerCase() as HexString,
        index: Number(BigInt(out_point.index)),
        blockNumber: Number(BigInt(block_number)),
        capacity: BigInt(output.capacity),
        type: output.type
          ? { codeHash: output.type.code_hash, hashType: output.type.hash_type, args: output.type.args }
          : null,
        data: output_data ?? '0x',
      });
    }
    if (objects.length < PAGE_SIZE) break;
    cursor = last_cursor;
  }
  return cells;
};

export const getTipBlockNumber = async (): Promise<number> =>
  Number(BigInt(await call('get_tip_block_number', [], hexSchema)));
