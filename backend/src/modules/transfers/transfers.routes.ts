import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { idempotent } from '../../middleware/idempotency.js';
import { moneyMovementLimit } from '../../middleware/rate-limit.js';
import {
  getTransfer,
  getTransfers,
  postExternalTransfer,
  postInternalTransfer,
  postInvoicePreview,
  postTransfer,
} from './transfers.controller.js';

export const transfersRouter: Router = Router();

// KYC is only required for bank cash-out (offramps), not for crypto deposits or sends.
// One endpoint for every send: the server decides internal vs Fiber from `to`.
transfersRouter.post('/', authenticate, moneyMovementLimit, idempotent, postTransfer);

transfersRouter.post('/internal', authenticate, moneyMovementLimit, idempotent, postInternalTransfer);
transfersRouter.post('/external', authenticate, moneyMovementLimit, idempotent, postExternalTransfer);
// Rate limited as it calls the node.
transfersRouter.post('/invoice/preview', authenticate, moneyMovementLimit, postInvoicePreview);
transfersRouter.get('/', authenticate, getTransfers);
transfersRouter.get('/:id', authenticate, getTransfer);
