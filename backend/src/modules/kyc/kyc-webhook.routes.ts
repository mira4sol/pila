import { Router } from 'express';
import { postDojahWebhook } from './kyc-webhook.controller.js';

export const dojahWebhookRouter: Router = Router();

dojahWebhookRouter.post('/', postDojahWebhook);
