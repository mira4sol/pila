import { Router } from 'express';
import { postAnchorWebhook } from './anchor-webhook.controller.js';

export const anchorWebhookRouter: Router = Router();

anchorWebhookRouter.post('/', postAnchorWebhook);
