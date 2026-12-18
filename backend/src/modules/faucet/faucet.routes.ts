import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { idempotent } from '../../middleware/idempotency.js';
import { moneyMovementLimit } from '../../middleware/rate-limit.js';
import { getFaucet, getFaucetClaimById, getFaucetClaims, postFaucetClaim } from './faucet.controller.js';

export const faucetRouter: Router = Router();

faucetRouter.get('/', authenticate, getFaucet);
faucetRouter.post('/claim', authenticate, moneyMovementLimit, idempotent, postFaucetClaim);
faucetRouter.get('/claims', authenticate, getFaucetClaims);
faucetRouter.get('/claims/:id', authenticate, getFaucetClaimById);
