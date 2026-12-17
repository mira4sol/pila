import { l1Enabled } from '../ckb/wallet.js';
import { config } from '../config/index.js';
import { db } from '../db/client.js';
import { resolveOnchainWithdrawals, scanL1Deposits } from '../modules/l1/l1.service.js';
import { listPendingOnchainTransfers } from '../repositories/transfers.repository.js';
import { logger } from '../utils/logger.js';

const BATCH_SIZE = 100;

const tick = async (): Promise<void> => {
  try {
    await resolveOnchainWithdrawals(await listPendingOnchainTransfers(db, BATCH_SIZE));
  } catch (err) {
    logger.error({ err }, 'L1 worker withdrawal sweep failed');
  }
  try {
    await scanL1Deposits();
  } catch (err) {
    logger.error({ err }, 'L1 worker deposit scan failed');
  }
};

/** Polls the CKB chain: credits and sweeps L1 deposits, settles L1 withdrawals. Off without L1_WALLET_SEED. */
export const startL1Worker = (): { stop: () => Promise<void> } => {
  if (!l1Enabled()) {
    logger.info('L1 worker not started: L1_WALLET_SEED is not set');
    return { stop: () => Promise.resolve() };
  }
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let current: Promise<void> = Promise.resolve();

  const schedule = (): void => {
    if (stopped) return;
    timer = setTimeout(() => {
      current = tick().finally(schedule);
    }, config.l1.pollIntervalMs);
  };

  current = tick().finally(schedule);
  logger.info(
    { pollIntervalMs: config.l1.pollIntervalMs, confirmations: config.l1.confirmations },
    'L1 worker started',
  );

  return {
    stop: async (): Promise<void> => {
      stopped = true;
      clearTimeout(timer);
      await current;
    },
  };
};
