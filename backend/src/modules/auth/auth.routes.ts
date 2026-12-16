import { Router } from 'express';
import { otpRequestLimit, otpVerifyLimit } from '../../middleware/rate-limit.js';
import { postOtpRequest, postOtpVerify } from './auth.controller.js';

export const authRouter: Router = Router();

authRouter.post('/otp/request', otpRequestLimit, postOtpRequest);
authRouter.post('/otp/verify', otpVerifyLimit, postOtpVerify);
