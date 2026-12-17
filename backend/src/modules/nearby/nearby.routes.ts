import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { idempotent } from '../../middleware/idempotency.js';
import { moneyMovementLimit } from '../../middleware/rate-limit.js';
import {
  deleteDeviceKey,
  getDeviceKeys,
  postDeviceKey,
  postSettleNearby,
} from './nearby.controller.js';

export const nearbyRouter: Router = Router();

nearbyRouter.get('/device-keys', authenticate, getDeviceKeys);
nearbyRouter.post('/device-keys', authenticate, postDeviceKey);
nearbyRouter.delete('/device-keys/:id', authenticate, deleteDeviceKey);
nearbyRouter.post('/settle', authenticate, moneyMovementLimit, idempotent, postSettleNearby);
