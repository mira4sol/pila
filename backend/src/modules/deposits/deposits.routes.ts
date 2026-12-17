import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { idempotent } from '../../middleware/idempotency.js';
import { moneyMovementLimit } from '../../middleware/rate-limit.js';
import { getL1DepositAddress, getL1DepositById, getL1Deposits } from '../l1/l1.controller.js';
import { getDepositById, getDeposits, postDeposit } from './deposits.controller.js';

export const depositsRouter: Router = Router();

depositsRouter.post('/', authenticate, moneyMovementLimit, idempotent, postDeposit);
depositsRouter.get('/', authenticate, getDeposits);
// L1 routes come before /:id, which would otherwise reject "l1" as a malformed id.
depositsRouter.get('/l1/address', authenticate, getL1DepositAddress);
depositsRouter.get('/l1', authenticate, getL1Deposits);
depositsRouter.get('/l1/:id', authenticate, getL1DepositById);
depositsRouter.get('/:id', authenticate, getDepositById);
