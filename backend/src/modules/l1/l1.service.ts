import {
  getLockBalances,
  getTipBlockNumber,
  listLiveCells,
  udtAmount,
  type LiveCell,
} from '../../ckb/client.js';
import {
  broadcast,
  buildSweep,
  buildWithdrawal,
  decodeTx,
  depositLock,
  encodeTx,
  getL1TxStatus,
  hotWalletSigner,
  isSecpLock,
  l1Enabled,
  l1Unavailable,
  markInputsSpent,
  minCkbWithdrawal,
  parseL1Address,
  signerAddress,
  userDepositSigner,
  withL1WalletLock,
} from '../../ckb/wallet.js';
import { ASSET_SYMBOLS, assetForUdtScript, type AssetSymbol, type Script } from '../../config/assets.js';
import { config } from '../../config/index.js';
import { db } from '../../db/client.js';
import type { L1DepositAddress } from '../../db/schema.js';
import {
  clearSweepTx,
  findDepositAddressByLockArgs,
  findDepositAddressByUser,
  findL1DepositByOutPoint,
  findL1DepositForUser,
  insertDepositAddress,
  insertL1DepositIfAbsent,
  countIdleDepositAddressesDue,
  listHotDepositAddresses,
  listIdleDepositAddressesDue,
  markDepositAddressScanned,
  touchDepositAddressWatch,
  listL1DepositsForUser,
  listSweepsInFlight,
  listUnsweptCredited,
  markL1DepositCredited,
  markSwept,
  setSweepTx,
  type L1DepositRecord,
} from '../../repositories/l1.repository.js';
import { findTransferById, insertTransfer } from '../../repositories/transfers.repository.js';
import { findUserById } from '../../repositories/users.repository.js';
import { badRequest, insufficientFunds, invalidDestination, notFound } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import { toDisplay } from '../../utils/money.js';
import {
  ensureSystemAccounts,
  ensureUserAccounts,
  getAccountId,
  getUserBalances,
  postLedgerTransaction,
} from '../ledger/ledger.service.js';
import { notifyL1DepositConfirmed } from '../notifications/notifications.service.js';
import {
  createInternalTransfer,
  finalizeExternalTransfer,
  postTransferReserve,
  type Transfer,
} from '../transfers/transfers.service.js';

/** A broadcast transaction the node has never heard of after this long is sent again. */
const REBROADCAST_AFTER_MS = 2 * 60_000;
/** A sweep not on chain after this long is abandoned; its cells are swept again. */
const SWEEP_STALE_MS = 10 * 60_000;

const requireL1 = (): void => {
  if (!l1Enabled()) throw l1Unavailable();
};

export const getDepositAddress = async (userId: string): Promise<L1DepositAddress> => {
  requireL1();
  const existing = await findDepositAddressByUser(db, userId);
  if (existing) {
    await touchDepositAddressWatch(db, existing.id);
    return existing;
  }
  const { address, lock } = await signerAddress(userDepositSigner(userId));
  const stored = await insertDepositAddress(db, { userId, address, lockArgs: lock.args });
  await touchDepositAddressWatch(db, stored.id);
  logger.info({ userId, address: stored.address }, 'L1 deposit address created');
  return stored;
};

export const listL1Deposits = async (
  userId: string,
  options: { limit: number; before?: Date },
): Promise<L1DepositRecord[]> => listL1DepositsForUser(db, userId, options);

export const getL1Deposit = async (userId: string, id: string): Promise<L1DepositRecord> => {
  const deposit = await findL1DepositForUser(db, id, userId);
  if (!deposit) throw notFound('Deposit not found');
  return deposit;
};

/** Confirmations of something committed in `blockNumber` when the tip is `tip` (1 = in the tip block). */
export const confirmationsAt = (blockNumber: number, tip: number): number =>
  Math.max(0, tip - blockNumber + 1);

/** What a cell at a deposit address is worth to the user; null for cells Pila does not credit. */
const depositValue = (cell: LiveCell): { asset: AssetSymbol; amount: bigint } | null => {
  if (cell.type === null) return cell.data === '0x' ? { asset: 'CKB', amount: cell.capacity } : null;
  const asset = assetForUdtScript(cell.type);
  if (asset === null || asset === 'CKB') return null;
  const amount = udtAmount(cell.data);
  return amount > 0n ? { asset, amount } : null;
};

/** Credits a confirmed L1 deposit exactly once: the conditional status update and the reference key both guard it. */
const creditL1Deposit = async (deposit: L1DepositRecord): Promise<L1DepositRecord | undefined> => {
  const { asset } = deposit;
  return db.transaction(async (tx) => {
    const credited = await markL1DepositCredited(tx, deposit.id);
    if (!credited) return undefined;
    await ensureSystemAccounts(tx);
    await ensureUserAccounts(tx, deposit.userId);
    const [floatId, userAccountId] = await Promise.all([
      getAccountId(tx, { type: 'node_float', asset }),
      getAccountId(tx, { type: 'user', asset, userId: deposit.userId }),
    ]);
    await postLedgerTransaction(tx, {
      type: 'deposit',
      asset,
      referenceKey: `l1deposit:${deposit.txHash}:${deposit.outputIndex}`,
      metadata: {
        network: 'l1',
        l1DepositId: deposit.id,
        txHash: deposit.txHash,
        outputIndex: deposit.outputIndex,
      },
      entries: [
        { accountId: floatId, direction: 'debit', amount: deposit.amount },
        { accountId: userAccountId, direction: 'credit', amount: deposit.amount },
      ],
    });
    return credited;
  });
};

const sweep = async (userId: string, cells: LiveCell[], depositIds: string[]): Promise<void> => {
  await withL1WalletLock(async () => {
    const built = await buildSweep(userId, cells);
    // Stored before broadcast, so a crash after sending cannot lead to a second sweep of the same cells.
    await setSweepTx(db, depositIds, built.hash);
    const outcome = await broadcast(built.tx);
    if (outcome.status === 'rejected') {
      await clearSweepTx(db, built.hash);
      logger.error({ userId, sweepTxHash: built.hash, reason: outcome.reason }, 'L1 sweep rejected');
      return;
    }
    await markInputsSpent(built.tx);
    logger.info({ userId, sweepTxHash: built.hash, cells: cells.length }, 'L1 deposits swept');
  });
};

/** Records new cells at one deposit address, credits those with enough confirmations, sweeps the credited. */
const scanAddress = async (address: L1DepositAddress, tip: number): Promise<void> => {
  const cells = await listLiveCells(await depositLock(address.lockArgs));
  const toSweep: { cell: LiveCell; depositId: string }[] = [];
  for (const cell of cells) {
    const value = depositValue(cell);
    if (!value) continue;
    await insertL1DepositIfAbsent(db, {
      userId: address.userId,
      asset: value.asset,
      amount: value.amount,
      capacity: cell.capacity,
      txHash: cell.txHash,
      outputIndex: cell.index,
      blockNumber: cell.blockNumber,
    });
    let deposit = await findL1DepositByOutPoint(db, cell.txHash, cell.index);
    if (!deposit) continue;
    if (deposit.status === 'pending' && confirmationsAt(cell.blockNumber, tip) >= config.l1.confirmations) {
      const credited = await creditL1Deposit(deposit);
      if (credited) {
        deposit = credited;
        logger.info(
          { l1DepositId: deposit.id, txHash: deposit.txHash, asset: deposit.asset },
          'L1 deposit credited',
        );
        // Never rejects; the credit above is committed whatever happens to the email.
        void notifyL1DepositConfirmed(deposit);
      }
    }
    if (deposit.status === 'credited' && deposit.sweepTxHash === null)
      toSweep.push({ cell, depositId: deposit.id });
  }
  if (toSweep.length === 0) return;
  await sweep(
    address.userId,
    toSweep.map((item) => item.cell),
    toSweep.map((item) => item.depositId),
  );
};

/** Marks committed sweeps done and releases the cells of sweeps that never landed. */
const checkSweeps = async (): Promise<void> => {
  const inFlight = await listSweepsInFlight(db);
  const byHash = new Map(inFlight.map((deposit) => [deposit.sweepTxHash ?? '', deposit]));
  for (const [hash, deposit] of byHash) {
    const { status } = await getL1TxStatus(hash);
    // Pila's own cells moving between its own addresses: one confirmation is enough.
    if (status === 'committed') {
      await markSwept(db, hash);
      continue;
    }
    const stale = Date.now() - (deposit.sweepSentAt?.getTime() ?? 0) > SWEEP_STALE_MS;
    if (status === 'rejected' || (status === 'unknown' && stale)) {
      logger.warn({ sweepTxHash: hash, status }, 'L1 sweep did not land; will sweep again');
      await clearSweepTx(db, hash);
    }
  }
};

/**
 * Which deposit addresses this poll scans. Checking every address on every poll costs one RPC call
 * per user, so only "hot" addresses get that: opened in the last watch window, or holding a deposit
 * that is still confirming or unswept. Every other address is rescanned round-robin, oldest first,
 * a capped batch per poll, which keeps the load flat however many users there are.
 */
const addressesToScan = async (): Promise<L1DepositAddress[]> => {
  const now = Date.now();
  const { watchWindowMs, idleScanIntervalMs, idleScanBatch } = config.l1;
  const scannedBefore = new Date(now - idleScanIntervalMs);
  const [hot, idle] = await Promise.all([
    listHotDepositAddresses(db, new Date(now - watchWindowMs)),
    listIdleDepositAddressesDue(db, { scannedBefore, limit: idleScanBatch }),
  ]);
  if (idle.length === idleScanBatch) {
    const due = await countIdleDepositAddressesDue(db, scannedBefore);
    // More addresses are due than one poll takes: idle users wait longer than the interval.
    if (due > idleScanBatch * 4) logger.warn({ due, batch: idleScanBatch }, 'L1 idle scan backlog');
  }
  const byId = new Map([...hot, ...idle].map((address) => [address.id, address]));
  return [...byId.values()];
};

export const scanL1Deposits = async (): Promise<void> => {
  const tip = await getTipBlockNumber();
  for (const address of await addressesToScan()) {
    try {
      await scanAddress(address, tip);
      await markDepositAddressScanned(db, address.id);
    } catch (err) {
      logger.error({ err, userId: address.userId }, 'L1 deposit scan failed for address');
    }
  }
  await checkSweeps();
};

export interface OnchainWithdrawalInput {
  asset: AssetSymbol;
  amount: bigint;
  address: string;
}

export type ResolvedL1Destination =
  | { kind: 'external'; address: string; lock: Script }
  /** Another Pila user's deposit address: paid inside the ledger, nothing goes on chain. */
  | { kind: 'internal'; address: string; userId: string };

const resolveDestination = async (senderId: string, address: string): Promise<ResolvedL1Destination> => {
  const parsed = await parseL1Address(address);
  const hot = await signerAddress(hotWalletSigner());
  if (parsed.lock.args === hot.lock.args && (await isSecpLock(parsed.lock)))
    throw invalidDestination('This is Pila’s own wallet address');
  const owner = (await isSecpLock(parsed.lock))
    ? await findDepositAddressByLockArgs(db, parsed.lock.args)
    : undefined;
  if (!owner) return { kind: 'external', ...parsed };
  if (owner.userId === senderId) throw invalidDestination('This is your own Pila deposit address');
  const recipient = await findUserById(db, owner.userId);
  if (recipient?.status !== 'active') throw invalidDestination('Recipient account is not active');
  return { kind: 'internal', address: parsed.address, userId: owner.userId };
};

const assertMinimum = (asset: AssetSymbol, amount: bigint, lock: Script): void => {
  if (amount <= 0n) throw badRequest('Amount must be greater than zero');
  if (asset !== 'CKB') return;
  const minimum = minCkbWithdrawal(lock);
  if (amount < minimum) {
    throw badRequest(
      `An L1 CKB withdrawal to this address must be at least ${toDisplay(minimum, 'CKB')} CKB`,
    );
  }
};

const balanceOf = async (userId: string, asset: AssetSymbol): Promise<bigint> =>
  (await getUserBalances(db, userId)).find((row) => row.asset === asset)?.balance ?? 0n;

/**
 * Pays `amount` to a CKB testnet address from the hot wallet. The signed transaction is built first
 * (so the exact CKB fee is known and reserved), stored with the transfer and the reserve in one DB
 * transaction, then broadcast. Only a definite node rejection reverses it here; anything else stays
 * pending for the L1 worker to resolve from the chain.
 */
export const createOnchainWithdrawal = async (
  senderId: string,
  input: OnchainWithdrawalInput,
): Promise<Transfer> => {
  requireL1();
  const destination = await resolveDestination(senderId, input.address);
  if (destination.kind === 'internal') {
    if (input.amount <= 0n) throw badRequest('Amount must be greater than zero');
    return createInternalTransfer(senderId, {
      asset: input.asset,
      amount: input.amount,
      recipient: { userId: destination.userId },
    });
  }
  assertMinimum(input.asset, input.amount, destination.lock);
  if ((await balanceOf(senderId, input.asset)) < input.amount) throw insufficientFunds();

  return withL1WalletLock(async () => {
    const built = await buildWithdrawal({ asset: input.asset, amount: input.amount, lock: destination.lock });
    // For a UDT the CKB fee and the new cell's capacity come out of Pila's own CKB, not the user's token.
    const feeReserve = input.asset === 'CKB' ? built.fee : 0n;
    const transfer = await db.transaction(async (tx) => {
      const created = await insertTransfer(tx, {
        kind: 'onchain',
        senderUserId: senderId,
        destination: destination.address,
        asset: input.asset,
        amount: input.amount,
        feeReserve,
        status: 'pending',
        chainTxHash: built.hash,
        chainTx: encodeTx(built.tx),
      });
      await postTransferReserve(tx, created);
      return created;
    });

    const outcome = await broadcast(built.tx);
    if (outcome.status === 'rejected') {
      logger.warn({ transferId: transfer.id, reason: outcome.reason }, 'L1 withdrawal rejected; reversing');
      const failed = await finalizeExternalTransfer(transfer, { status: 'failed', reason: outcome.reason });
      return failed ?? (await findTransferById(db, transfer.id)) ?? transfer;
    }
    await markInputsSpent(built.tx);
    if (outcome.status === 'unknown') {
      logger.error(
        { transferId: transfer.id, txHash: built.hash, reason: outcome.reason },
        'L1 broadcast outcome unknown; left pending for the worker',
      );
    } else {
      logger.info({ transferId: transfer.id, txHash: built.hash }, 'L1 withdrawal sent');
    }
    return transfer;
  });
};

export interface OnchainWithdrawalPreview {
  address: string;
  internal: boolean;
  /** Smallest amount this address can receive in this asset (CKB: the cell's own size). */
  minAmount: bigint;
  /** Network fee charged on top of the amount; null when it could not be worked out. */
  fee: bigint | null;
  problem: string | null;
}

/** What sending to an address would cost, checked the same way createOnchainWithdrawal checks it. */
export const previewOnchainWithdrawal = async (
  senderId: string,
  input: { asset: AssetSymbol; amount?: bigint; address: string },
): Promise<OnchainWithdrawalPreview> => {
  requireL1();
  const destination = await resolveDestination(senderId, input.address);
  if (destination.kind === 'internal') {
    return { address: destination.address, internal: true, minAmount: 1n, fee: 0n, problem: null };
  }
  const minAmount = input.asset === 'CKB' ? minCkbWithdrawal(destination.lock) : 1n;
  const base = { address: destination.address, internal: false, minAmount };
  if (input.amount === undefined) return { ...base, fee: null, problem: null };
  if (input.amount < minAmount) {
    return {
      ...base,
      fee: null,
      problem: `The minimum is ${toDisplay(minAmount, input.asset)} ${input.asset}.`,
    };
  }
  try {
    const built = await buildWithdrawal({ asset: input.asset, amount: input.amount, lock: destination.lock });
    const fee = input.asset === 'CKB' ? built.fee : 0n;
    const enough = (await balanceOf(senderId, input.asset)) >= input.amount + fee;
    return { ...base, fee, problem: enough ? null : 'Insufficient funds.' };
  } catch (err) {
    return { ...base, fee: null, problem: err instanceof Error ? err.message : 'Cannot send right now.' };
  }
};

const resolveWithdrawal = async (transfer: Transfer, tip: number): Promise<void> => {
  if (transfer.chainTxHash === null || transfer.chainTx === null) return;
  const { status, blockNumber, reason } = await getL1TxStatus(transfer.chainTxHash);
  if (status === 'committed' && blockNumber !== null) {
    if (confirmationsAt(blockNumber, tip) < config.l1.confirmations) return;
    await finalizeExternalTransfer(transfer, { status: 'succeeded', fee: transfer.feeReserve });
    return;
  }
  if (status === 'rejected') {
    await finalizeExternalTransfer(transfer, {
      status: 'failed',
      reason: reason ?? 'L1 transaction rejected',
    });
    return;
  }
  if (status !== 'unknown' || Date.now() - transfer.updatedAt.getTime() < REBROADCAST_AFTER_MS) return;

  const tx = decodeTx(transfer.chainTx);
  const outcome = await withL1WalletLock(() => broadcast(tx));
  if (outcome.status !== 'rejected') {
    logger.warn({ transferId: transfer.id, outcome: outcome.status }, 'L1 withdrawal rebroadcast');
    return;
  }
  // Rejected now may mean it was committed in between; only fail it if the chain still has no record.
  if ((await getL1TxStatus(transfer.chainTxHash)).status !== 'unknown') return;
  await finalizeExternalTransfer(transfer, { status: 'failed', reason: outcome.reason });
};

export const resolveOnchainWithdrawals = async (transfers: Transfer[]): Promise<void> => {
  if (transfers.length === 0) return;
  const tip = await getTipBlockNumber();
  for (const transfer of transfers) {
    if (transfer.chainTx) await markInputsSpent(decodeTx(transfer.chainTx));
    try {
      await resolveWithdrawal(transfer, tip);
    } catch (err) {
      logger.error({ err, transferId: transfer.id }, 'L1 withdrawal check failed');
    }
  }
};

export interface L1Holdings {
  hotWalletAddress: string;
  /** Per asset: hot wallet balance plus credited deposits not yet swept into it. */
  assets: Record<AssetSymbol, bigint>;
}

/** What Pila holds on L1 for users, for reconciliation against node_float. */
export const getL1Holdings = async (): Promise<L1Holdings | null> => {
  if (!l1Enabled()) return null;
  const { address, lock } = await signerAddress(hotWalletSigner());
  const [hot, unswept] = await Promise.all([getLockBalances(lock), listUnsweptCredited(db)]);
  const assets = Object.fromEntries(ASSET_SYMBOLS.map((asset) => [asset, hot.assets[asset]])) as Record<
    AssetSymbol,
    bigint
  >;
  for (const deposit of unswept) assets[deposit.asset] += deposit.amount;
  return { hotWalletAddress: address, assets };
};

export const hotWalletAddress = async (): Promise<string> => {
  requireL1();
  return (await signerAddress(hotWalletSigner())).address;
};
