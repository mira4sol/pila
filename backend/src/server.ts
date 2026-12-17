import { createApp } from './app.js';
import { config } from './config/index.js';
import { pool } from './db/client.js';
import { assertNodeReady } from './fiber/client.js';
import { logger } from './utils/logger.js';
import { startL1Worker } from './workers/l1.worker.js';
import { startChannelKeeper } from './workers/channel-keeper.worker.js';
import { startOfframpWorker } from './workers/offramp.worker.js';
import { startSettlementWorker } from './workers/settlement.worker.js';

const main = async (): Promise<void> => {
  await pool.query('select 1');
  const node = await assertNodeReady();
  logger.info(
    { pubkey: node.pubkey, version: node.version, network: config.fiber.network },
    'Fiber node ready',
  );

  const worker = startSettlementWorker();
  const offrampWorker = startOfframpWorker();
  const channelKeeper = startChannelKeeper();
  const l1Worker = startL1Worker();
  const server = createApp().listen(config.port, () => {
    logger.info({ port: config.port }, 'API listening');
  });

  const shutdown = (signal: string): void => {
    logger.info({ signal }, 'Shutting down');
    server.close();
    void Promise.all([worker.stop(), offrampWorker.stop(), channelKeeper.stop(), l1Worker.stop()]).finally(() => pool.end());
  };
  process.once('SIGINT', () => {
    shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    shutdown('SIGTERM');
  });
};

main().catch((err: unknown) => {
  logger.fatal({ err }, 'Startup failed');
  process.exit(1);
});
