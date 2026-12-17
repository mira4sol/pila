import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { idempotent } from '../../middleware/idempotency.js';
import { moneyMovementLimit } from '../../middleware/rate-limit.js';
import { postOnchainPreview } from '../l1/l1.controller.js';
import {
  getTransfer,
  getTransfers,
  postExternalTransfer,
  postInternalTransfer,
  postInvoicePreview,
  postOnchainTransfer,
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
// Withdrawal to a CKB L1 (testnet) address; POST / also accepts one as `to`.
transfersRouter.post('/onchain', authenticate, moneyMovementLimit, idempotent, postOnchainTransfer);
transfersRouter.post('/onchain/preview', authenticate, moneyMovementLimit, postOnchainPreview);
transfersRouter.get('/', authenticate, getTransfers);
transfersRouter.get('/:id', authenticate, getTransfer);
