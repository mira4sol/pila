import express, { type Express } from 'express';
import { config } from './config/index.js';
import { cors } from './middleware/cors.js';
import { getLiquidityReport } from './modules/liquidity/liquidity.service.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { assetsRouter } from './modules/assets/assets.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { banksRouter } from './modules/banks/banks.routes.js';
import { depositsRouter } from './modules/deposits/deposits.routes.js';
import { faucetRouter } from './modules/faucet/faucet.routes.js';
import { dojahWebhookRouter } from './modules/kyc/kyc-webhook.routes.js';
import { kycRouter } from './modules/kyc/kyc.routes.js';
import { nearbyRouter } from './modules/nearby/nearby.routes.js';
import { anchorWebhookRouter } from './modules/offramps/anchor-webhook.routes.js';
import { offrampsRouter } from './modules/offramps/offramps.routes.js';
import { ratesRouter } from './modules/prices/prices.routes.js';
import { paymentLinksRouter } from './modules/payment-links/payment-links.routes.js';
import { recipientsRouter } from './modules/recipients/recipients.routes.js';
import { transfersRouter } from './modules/transfers/transfers.routes.js';
import { usersRouter } from './modules/users/users.routes.js';
import { walletRouter } from './modules/wallet/wallet.routes.js';

export const createApp = (): Express => {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(cors);

  // Signature is computed over the exact bytes, so this route gets a raw body before any JSON parser.
  app.use('/v1/webhooks/dojah', express.raw({ type: '*/*', limit: '1mb' }), dojahWebhookRouter);
  app.use('/v1/webhooks/anchor', express.raw({ type: '*/*', limit: '1mb' }), anchorWebhookRouter);

  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // Channel keeper's latest pass: per asset, sendable/receivable amounts and what it is doing.
  app.get('/health/liquidity', (_req, res) => {
    res.json(getLiquidityReport() ?? { checkedAt: null, assets: [] });
  });

  app.use('/v1/auth', authRouter);
  app.use('/v1/me', usersRouter);
  app.use('/v1/kyc', kycRouter);
  app.use('/v1/assets', assetsRouter);
  app.use('/v1/rates', ratesRouter);
  app.use('/v1/wallet', walletRouter);
  app.use('/v1/deposits', depositsRouter);
  app.use('/v1/faucet', faucetRouter);
  app.use('/v1/payment-links', paymentLinksRouter);
  app.use('/v1/transfers', transfersRouter);
  app.use('/v1/nearby', nearbyRouter);
  app.use('/v1/recipients', recipientsRouter);
  app.use('/v1/banks', banksRouter);
  app.use('/v1/offramps', offrampsRouter);
  app.use('/v1/admin', adminRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
};
