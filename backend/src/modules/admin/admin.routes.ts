import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { requireAdmin } from '../../middleware/require-admin.js';
import { getOverview, getUserDetail, getUsers, patchUserKyc, patchUserRole } from './admin.controller.js';

export const adminRouter = Router();

adminRouter.use(authenticate, requireAdmin);

adminRouter.get('/overview', getOverview);
adminRouter.get('/users', getUsers);
adminRouter.get('/users/:userId', getUserDetail);
adminRouter.patch('/users/:userId/kyc', patchUserKyc);
adminRouter.patch('/users/:userId/role', patchUserRole);
