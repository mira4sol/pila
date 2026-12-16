import { Router } from 'express';
import { publicLookupLimit } from '../../middleware/rate-limit.js';
import { getRates } from './prices.controller.js';

export const ratesRouter: Router = Router();

// Public: rates carry nothing about the user, and the frontend shows them before sign-in too.
ratesRouter.get('/', publicLookupLimit, getRates);
