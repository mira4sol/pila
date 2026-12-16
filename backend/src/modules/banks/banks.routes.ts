import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { nameEnquiryLimit } from '../../middleware/rate-limit.js';
import { getNgAccountName, getNgBanks } from './banks.controller.js';

export const banksRouter: Router = Router();

// Only Nigeria has a bank list: US recipients type their routing and account numbers.
banksRouter.get('/ng', authenticate, getNgBanks);
banksRouter.get('/ng/resolve', authenticate, nameEnquiryLimit, getNgAccountName);
