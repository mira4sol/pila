import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { getMe, patchMe } from './users.controller.js';

export const usersRouter: Router = Router();

usersRouter.get('/', authenticate, getMe);
usersRouter.patch('/', authenticate, patchMe);
