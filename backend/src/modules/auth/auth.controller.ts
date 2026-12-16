import type { RequestHandler } from 'express';
import { z } from 'zod';
import { parse } from '../../utils/validation.js';
import { requestOtp, verifyOtp } from './auth.service.js';

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email({ error: 'Invalid email' }));

const otpRequestSchema = z.object({ email: emailSchema });
const otpVerifySchema = z.object({
  email: emailSchema,
  code: z.string().regex(/^\d{6}$/, 'Code must be 6 digits'),
});

export const postOtpRequest: RequestHandler = async (req, res) => {
  const { email } = parse(otpRequestSchema, req.body);
  await requestOtp(email);
  res.status(202).json({ message: 'If that address can receive email, a sign-in code is on its way.' });
};

export const postOtpVerify: RequestHandler = async (req, res) => {
  const { email, code } = parse(otpVerifySchema, req.body);
  res.status(200).json(await verifyOtp(email, code));
};
