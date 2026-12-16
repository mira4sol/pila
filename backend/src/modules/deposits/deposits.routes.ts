import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { idempotent } from '../../middleware/idempotency.js';
import { moneyMovementLimit } from '../../middleware/rate-limit.js';
import { requireKyc } from '../../middleware/require-kyc.js';
import { getDepositById, getDeposits, postDeposit } from './deposits.controller.js';

export const depositsRouter: Router = Router();

depositsRouter.post('/', authenticate, requireKyc, moneyMovementLimit, idempotent, postDeposit);
depositsRouter.get('/', authenticate, getDeposits);
depositsRouter.get('/:id', authenticate, getDepositById);
