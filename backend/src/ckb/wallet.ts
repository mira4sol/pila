import { createHmac } from 'node:crypto';
import { ccc } from '@ckb-ccc/core';
import {
  assetForUdtScript,
  getAsset,
  type AssetSymbol,
  type HexString,
  type Script,
} from '../config/assets.js';
import { config } from '../config/index.js';
import { AppError, invalidDestination, liquidityUnavailable } from '../utils/errors.js';
import type { LiveCell } from './client.js';

/**
 * Pila's L1 (CKB testnet) wallet: key derivation, transaction building, signing and broadcast.
 *
 * Keys are derived from L1_WALLET_SEED, never stored: one deposit key per user and one hot wallet
 * key. Deposits are swept from a user's address into the hot wallet once credited; withdrawals are
 * paid from the hot wallet. All building and sending goes through withL1WalletLock so two
 * transactions never pick the same input cells.
 */

const SECP256K1_ORDER = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const TYPE_ID_CODE_HASH = '0x00000000000000000000000000000000000000000000000000545950455f4944';
/** A UDT output's spare capacity must cover at least this much fee to pay the sweep fee from it. */
const MIN_SPARE_FOR_FEE = 1_000_000n;
const CELL_DEP_CACHE_MS = 10 * 60_000;

/** Destination locks we let users withdraw to: well-known testnet locks someone can actually spend. */
const ALLOWED_LOCKS = [
  ccc.KnownScript.Secp256k1Blake160,
  ccc.KnownScript.Secp256k1Multisig,
  ccc.KnownScript.Secp256k1MultisigV2,
  ccc.KnownScript.AnyoneCanPay,
  ccc.KnownScript.OmniLock,
  ccc.KnownScript.JoyId,
  ccc.KnownScript.PWLock,
  ccc.KnownScript.NostrLock,
];

const TESTNET_ADDRESS = /^ckt1[02-9ac-hj-np-z]+$/i;
const MAINNET_ADDRESS = /^ckb1[02-9ac-hj-np-z]+$/i;

export const l1Enabled = (): boolean => config.l1.seed !== null;

export const l1Unavailable = (): AppError =>
  new AppError(503, 'SERVICE_UNAVAILABLE', 'L1 deposits and withdrawals are not enabled on this server');

const requireSeed = (): Buffer => {
  if (config.l1.seed === null) throw l1Unavailable();
  return Buffer.from(config.l1.seed, 'hex');
};

let client: ccc.Client | undefined;

export const l1Client = (): ccc.Client => {
  client ??= ccc.ClientPublicTestnet.open({ urls: [config.ckb.rpcUrl] } as never).value;
  return client;
};

/** HMAC-SHA256(seed, label), redrawn in the (practically impossible) case it is not a valid secp256k1 key. */
const deriveKey = (label: string): HexString => {
  const seed = requireSeed();
  for (let counter = 0; ; counter += 1) {
    const key = createHmac('sha256', seed).update(`pila/l1/${label}/${counter}`).digest('hex');
    const scalar = BigInt(`0x${key}`);
    if (scalar > 0n && scalar < SECP256K1_ORDER) return `0x${key}`;
  }
};

export const userDepositSigner = (userId: string): ccc.SignerCkbPrivateKey =>
  new ccc.SignerCkbPrivateKey(l1Client(), deriveKey(`deposit/${userId}`));

let hot: ccc.SignerCkbPrivateKey | undefined;

export const hotWalletSigner = (): ccc.SignerCkbPrivateKey => {
  hot ??= new ccc.SignerCkbPrivateKey(l1Client(), deriveKey('hot'));
  return hot;
};

const toScript = (script: ccc.Script): Script => ({
  codeHash: script.codeHash,
  hashType: script.hashType,
  args: script.args,
});

export const signerAddress = async (
  signer: ccc.SignerCkbPrivateKey,
): Promise<{ address: string; lock: Script }> => {
  const address = await signer.getRecommendedAddressObj();
  return { address: address.toString(), lock: toScript(address.script) };
};

/** The secp256k1/blake160 lock with these args: what every deposit address uses. */
export const depositLock = async (lockArgs: string): Promise<Script> => {
  const secp = await l1Client().getKnownScript(ccc.KnownScript.Secp256k1Blake160);
  return { codeHash: secp.codeHash, hashType: secp.hashType, args: lockArgs as HexString };
};

export const isSecpLock = async (lock: Script): Promise<boolean> => {
  const secp = await l1Client().getKnownScript(ccc.KnownScript.Secp256k1Blake160);
  return lock.codeHash === secp.codeHash && lock.hashType === secp.hashType;
};

export const addressForLock = (lock: Script): string => ccc.Address.fromScript(lock, l1Client()).toString();

export const isL1Address = (value: string): boolean =>
  TESTNET_ADDRESS.test(value) || MAINNET_ADDRESS.test(value);

/** Parses a withdrawal destination: a testnet address with a lock someone can spend. */
export const parseL1Address = async (value: string): Promise<{ address: string; lock: Script }> => {
  const trimmed = value.trim();
  if (MAINNET_ADDRESS.test(trimmed))
    throw invalidDestination('This is a Nervos mainnet address. Pila supports testnet addresses (ckt1…) only for now.');
  if (!TESTNET_ADDRESS.test(trimmed)) throw invalidDestination('Not a Nervos testnet address. It should start with ckt1.');
  let parsed: ccc.Address;
  try {
    parsed = await ccc.Address.fromString(trimmed, l1Client());
  } catch {
    throw invalidDestination('Not a valid Nervos testnet address');
  }
  const known = await Promise.all(ALLOWED_LOCKS.map((script) => l1Client().getKnownScript(script)));
  const supported = known.some(
    (script) => script.codeHash === parsed.script.codeHash && script.hashType === parsed.script.hashType,
  );
  if (!supported) throw invalidDestination('Pila can’t send to this kind of Nervos address');
  return { address: parsed.toString(), lock: toScript(parsed.script) };
};

const resolvedDeps = new Map<AssetSymbol, { at: number; deps: Promise<ccc.CellDepLike[]> }>();

const resolveCellDeps = async (asset: AssetSymbol): Promise<ccc.CellDepLike[]> =>
  Promise.all(
    getAsset(asset).udtCellDeps.map(async (dep): Promise<ccc.CellDepLike> => {
      if ('outPoint' in dep) return { outPoint: dep.outPoint, depType: 'code' };
      const script = { codeHash: TYPE_ID_CODE_HASH, hashType: 'type' as const, args: dep.typeIdArgs };
      for await (const cell of l1Client().findCells({
        script,
        scriptType: 'type',
        scriptSearchMode: 'exact',
      })) {
        return { outPoint: cell.outPoint, depType: 'code' };
      }
      throw new Error(`No live code cell for ${asset} (type id ${dep.typeIdArgs})`);
    }),
  );

/** The UDT's code cells, found once and kept for a while (a Type ID cell moves when upgraded). */
const udtCellDeps = (asset: AssetSymbol): Promise<ccc.CellDepLike[]> => {
  const cached = resolvedDeps.get(asset);
  if (cached && Date.now() - cached.at < CELL_DEP_CACHE_MS) return cached.deps;
  const deps = resolveCellDeps(asset);
  resolvedDeps.set(asset, { at: Date.now(), deps });
  deps.catch(() => resolvedDeps.delete(asset));
  return deps;
};

const udtType = (asset: AssetSymbol): Script => {
  const script = getAsset(asset).udtTypeScript;
  if (!script) throw new Error(`${asset} is not a UDT`);
  return script;
};

const udtData = (amount: bigint): HexString => ccc.hexFrom(ccc.numLeToBytes(amount, 16));

/** The smallest CKB amount a withdrawal can send to `lock`: the cell must hold its own size. */
export const minCkbWithdrawal = (lock: Script): bigint =>
  BigInt(ccc.CellOutput.from({ lock }, '0x').occupiedSize) * 100_000_000n;

let chain: Promise<unknown> = Promise.resolve();

/** Runs L1 wallet work one task at a time, so concurrent transactions never spend the same cells. */
export const withL1WalletLock = <T>(task: () => Promise<T>): Promise<T> => {
  const run = chain.then(task, task);
  chain = run.catch(() => undefined);
  return run;
};

export interface BuiltTransaction {
  tx: ccc.Transaction;
  hash: HexString;
  /** Network fee in shannons. */
  fee: bigint;
}

const isInsufficient = (err: unknown): boolean =>
  err instanceof ccc.ErrorTransactionInsufficientCapacity ||
  err instanceof ccc.ErrorTransactionInsufficientCoin;

const finish = async (tx: ccc.Transaction): Promise<BuiltTransaction> => ({
  tx,
  hash: tx.hash(),
  fee: await tx.getFee(l1Client()),
});

/**
 * A signed hot-wallet transaction paying `amount` of `asset` to `lock`. For CKB the network fee is
 * on top of the amount; for a UDT the hot wallet also provides the CKB the new token cell occupies.
 */
export const buildWithdrawal = async (input: {
  asset: AssetSymbol;
  amount: bigint;
  lock: Script;
}): Promise<BuiltTransaction> => {
  const signer = hotWalletSigner();
  const { lock: hotLock } = await signerAddress(signer);
  const tx = ccc.Transaction.from({});
  try {
    if (input.asset === 'CKB') {
      tx.addOutput({ lock: input.lock, capacity: input.amount });
    } else {
      const type = udtType(input.asset);
      tx.addCellDeps(await udtCellDeps(input.asset));
      tx.addOutput({ lock: input.lock, type }, udtData(input.amount));
      await tx.completeInputsByUdt(signer, type);
      const change = (await tx.getInputsUdtBalance(l1Client(), type)) - input.amount;
      if (change > 0n) tx.addOutput({ lock: hotLock, type }, udtData(change));
    }
    await tx.completeInputsByCapacity(signer);
    await tx.completeFeeBy(signer);
  } catch (err) {
    if (isInsufficient(err)) {
      throw liquidityUnavailable(
        `Pila’s L1 wallet can’t cover this ${input.asset} withdrawal right now. Try a smaller amount or try again later.`,
      );
    }
    throw err;
  }
  return finish(await signer.signTransaction(tx));
};

/**
 * Moves credited deposit cells from a user's deposit address into the hot wallet. Each UDT cell is
 * re-created as is under the hot lock; CKB cells merge into one output that pays the fee. With no
 * CKB cell, the fee comes from a UDT cell's spare capacity, else from the hot wallet.
 */
export const buildSweep = async (userId: string, cells: LiveCell[]): Promise<BuiltTransaction> => {
  const user = userDepositSigner(userId);
  const hotSigner = hotWalletSigner();
  const [{ lock: userLock }, { lock: hotLock }] = await Promise.all([
    signerAddress(user),
    signerAddress(hotSigner),
  ]);
  let tx = ccc.Transaction.from({});
  let ckb = 0n;
  let feeOutput: number | null = null;
  for (const cell of cells) {
    tx.addInput({
      previousOutput: { txHash: cell.txHash, index: cell.index },
      cellOutput: { capacity: cell.capacity, lock: userLock, type: cell.type },
      outputData: cell.data,
    });
    if (cell.type === null) {
      ckb += cell.capacity;
      continue;
    }
    tx.addOutput({ lock: hotLock, type: cell.type, capacity: cell.capacity }, cell.data);
    const index = tx.outputs.length - 1;
    const occupied = BigInt(tx.outputs[index]?.occupiedSize ?? 0) * 100_000_000n;
    if (feeOutput === null && cell.capacity - occupied >= MIN_SPARE_FOR_FEE) feeOutput = index;
  }
  if (ckb > 0n) feeOutput = tx.addOutput({ lock: hotLock, capacity: ckb }) - 1;
  for (const deps of await Promise.all(sweptUdtAssets(cells).map(udtCellDeps))) tx.addCellDeps(deps);

  tx = await user.prepareTransaction(tx);
  if (feeOutput === null) await tx.completeFeeBy(hotSigner);
  else await tx.completeFeeChangeToOutput(hotSigner, feeOutput);
  tx = await user.signOnlyTransaction(tx);
  tx = await hotSigner.signOnlyTransaction(tx);
  return finish(tx);
};

const sweptUdtAssets = (cells: LiveCell[]): AssetSymbol[] => [
  ...new Set(
    cells.flatMap((cell) => {
      const asset = cell.type ? assetForUdtScript(cell.type) : null;
      return asset && asset !== 'CKB' ? [asset] : [];
    }),
  ),
];

export type BroadcastOutcome =
  | { status: 'sent' }
  /** The node answered with an error: it did not accept the transaction. */
  | { status: 'rejected'; reason: string }
  /** No answer (timeout, connection reset): the transaction may or may not have reached the node. */
  | { status: 'unknown'; reason: string };

export const broadcast = async (tx: ccc.Transaction): Promise<BroadcastOutcome> => {
  try {
    // Outputs are checked by us (parseL1Address); the node's default validator refuses UDT outputs.
    await l1Client().sendTransaction(tx, 'passthrough');
    return { status: 'sent' };
  } catch (err) {
    if (err instanceof ccc.ErrorClientDuplicatedTransaction) return { status: 'sent' };
    const reason = err instanceof Error ? err.message : String(err);
    if (err instanceof ccc.ErrorClientBase) return { status: 'rejected', reason };
    return { status: 'unknown', reason };
  }
};

export interface L1TxStatus {
  status: 'sent' | 'pending' | 'proposed' | 'committed' | 'unknown' | 'rejected';
  blockNumber: number | null;
  reason: string | null;
}

export const getL1TxStatus = async (hash: string): Promise<L1TxStatus> => {
  const response = await l1Client().getTransaction(hash);
  if (!response) return { status: 'unknown', blockNumber: null, reason: null };
  return {
    status: response.status,
    blockNumber: response.blockNumber === undefined ? null : Number(response.blockNumber),
    reason: response.reason ?? null,
  };
};

/** Keeps cells spent by a not-yet-committed transaction out of new transactions (after a restart too). */
export const markInputsSpent = async (tx: ccc.Transaction): Promise<void> => {
  await l1Client().cache.markUnusable(tx.inputs.map((input) => input.previousOutput));
};

export const encodeTx = (tx: ccc.Transaction): string => ccc.hexFrom(tx.toBytes());

export const decodeTx = (hex: string): ccc.Transaction => ccc.Transaction.fromBytes(hex);
