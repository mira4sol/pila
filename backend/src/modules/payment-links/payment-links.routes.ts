import { Router } from 'express';
import { publicLookupLimit } from '../../middleware/rate-limit.js';
import { getPaymentLink } from './payment-links.controller.js';

export const paymentLinksRouter: Router = Router();

paymentLinksRouter.get('/:shortId', publicLookupLimit, getPaymentLink);
