import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { idempotent } from '../../middleware/idempotency.js';
import { moneyMovementLimit } from '../../middleware/rate-limit.js';
import { requireKyc } from '../../middleware/require-kyc.js';
import {
  getTransfer,
  getTransfers,
  postExternalTransfer,
  postInternalTransfer,
  postInvoicePreview,
  postTransfer,
} from './transfers.controller.js';

export const transfersRouter: Router = Router();

// One endpoint for every send: the server decides internal vs Fiber from `to`.
transfersRouter.post('/', authenticate, requireKyc, moneyMovementLimit, idempotent, postTransfer);

transfersRouter.post(
  '/internal',
  authenticate,
  requireKyc,
  moneyMovementLimit,
  idempotent,
  postInternalTransfer,
);
transfersRouter.post(
  '/external',
  authenticate,
  requireKyc,
  moneyMovementLimit,
  idempotent,
  postExternalTransfer,
);
// Reading an invoice moves no money, so it needs no KYC; rate limited as it calls the node.
transfersRouter.post('/invoice/preview', authenticate, moneyMovementLimit, postInvoicePreview);
transfersRouter.get('/', authenticate, getTransfers);
transfersRouter.get('/:id', authenticate, getTransfer);
