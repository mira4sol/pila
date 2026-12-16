import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { getStatus, postKycSession } from './kyc.controller.js';

export const kycRouter: Router = Router();

kycRouter.post('/session', authenticate, postKycSession);
kycRouter.get('/status', authenticate, getStatus);
