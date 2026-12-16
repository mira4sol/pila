import { config } from '../config/index.js';
import { maintainChannels } from '../modules/liquidity/liquidity.service.js';
import { withAdvisoryLock } from '../repositories/locks.repository.js';
import { logger } from '../utils/logger.js';

/** Advisory lock id: only one API process may open channels at a time. */
const CHANNEL_KEEPER_LOCK = 724_310_001;

const tick = async (): Promise<void> => {
  try {
    await withAdvisoryLock(CHANNEL_KEEPER_LOCK, maintainChannels);
  } catch (err) {
    logger.error({ err }, 'Channel keeper pass failed');
  }
};

/**
 * Keeps a funded public channel open for every supported asset (see config/liquidity.ts):
 * reconnects dropped peers, replaces closed or drained channels, and abandons stuck opens.
 * Runs once at start, then on an interval.
 */
export const startChannelKeeper = (): { stop: () => Promise<void> } => {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let current: Promise<void> = Promise.resolve();

  const run = (): void => {
    if (stopped) return;
    current = tick().finally(() => {
      if (!stopped) timer = setTimeout(run, config.channelKeeper.intervalMs);
    });
  };

  if (config.channelKeeper.enabled) run();
  else logger.warn('Channel keeper disabled (CHANNEL_KEEPER_ENABLED=false)');

  return {
    stop: async () => {
      stopped = true;
      clearTimeout(timer);
      await current;
    },
  };
};
