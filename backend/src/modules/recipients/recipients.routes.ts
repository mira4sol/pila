import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import {
  getRecipientById,
  getRecipients,
  patchRecipient,
  postRecipient,
  removeRecipient,
} from './recipients.controller.js';

export const recipientsRouter: Router = Router();

recipientsRouter.post('/', authenticate, postRecipient);
recipientsRouter.get('/', authenticate, getRecipients);
recipientsRouter.get('/:id', authenticate, getRecipientById);
recipientsRouter.patch('/:id', authenticate, patchRecipient);
recipientsRouter.delete('/:id', authenticate, removeRecipient);
