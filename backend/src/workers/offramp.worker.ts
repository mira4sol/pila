import { config } from '../config/index.js';
import { db } from '../db/client.js';
import { syncOfframp } from '../modules/offramps/offramps.service.js';
import { listOpenOfframps } from '../repositories/offramps.repository.js';
import { logger } from '../utils/logger.js';

const BATCH_SIZE = 100;

/**
 * Polls Anchor for every cash out that is not final: re-submits ones whose submit outcome was
 * unknown and checks in-flight transfers until they complete or fail. Webhooks only speed this up.
 */
const tick = async (): Promise<void> => {
  let open;
  try {
    open = await listOpenOfframps(db, BATCH_SIZE);
  } catch (err) {
    logger.error({ err }, 'Offramp worker could not list open cash outs');
    return;
  }
  for (const offramp of open) {
    try {
      await syncOfframp(offramp);
    } catch (err) {
      logger.error({ err, offrampId: offramp.id }, 'Offramp worker failed to sync a cash out');
    }
  }
};

export const startOfframpWorker = (): { stop: () => Promise<void> } => {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let current: Promise<void> = Promise.resolve();

  const schedule = (): void => {
    if (stopped) return;
    timer = setTimeout(() => {
      current = tick().finally(schedule);
    }, config.anchor.pollIntervalMs);
  };

  schedule();
  logger.info({ pollIntervalMs: config.anchor.pollIntervalMs }, 'Offramp worker started');

  return {
    stop: async (): Promise<void> => {
      stopped = true;
      clearTimeout(timer);
      await current;
    },
  };
};
