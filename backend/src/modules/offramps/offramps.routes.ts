import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { idempotent } from '../../middleware/idempotency.js';
import { moneyMovementLimit } from '../../middleware/rate-limit.js';
import { requireKyc } from '../../middleware/require-kyc.js';
import { getOfframp, getOfframps, postOfframp, postQuote } from './offramps.controller.js';

export const offrampsRouter: Router = Router();

offrampsRouter.post('/quote', authenticate, requireKyc, postQuote);
offrampsRouter.post('/', authenticate, requireKyc, moneyMovementLimit, idempotent, postOfframp);
offrampsRouter.get('/', authenticate, getOfframps);
offrampsRouter.get('/:id', authenticate, getOfframp);
