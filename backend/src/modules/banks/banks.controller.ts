import type { Request, Response } from 'express';
import { z } from 'zod';
import { parse } from '../../utils/validation.js';
import { listNgBanks, resolveNgAccount } from './banks.service.js';

const resolveQuerySchema = z.object({
  bankCode: z
    .string()
    .trim()
    .regex(/^\d{5,6}$/, 'Bank code must be the 5 or 6-digit NIP code'),
  accountNumber: z
    .string()
    .trim()
    .regex(/^\d{10}$/, 'Account number must be exactly 10 digits'),
});

export const getNgBanks = async (_req: Request, res: Response): Promise<void> => {
  const banks = await listNgBanks();
  res.json({ country: 'NG', banks });
};

export const getNgAccountName = async (req: Request, res: Response): Promise<void> => {
  const { bankCode, accountNumber } = parse(resolveQuerySchema, req.query);
  const resolved = await resolveNgAccount(bankCode, accountNumber);
  res.json({
    accountName: resolved.accountName,
    accountNumber: resolved.accountNumber,
    bankCode: resolved.bank.code,
    bankName: resolved.bank.name,
  });
};
