import { z } from 'zod';
import { assetSchema, displayAmountSchema } from '../../utils/validation.js';

export const offrampRequestSchema = z
  .strictObject({
    asset: assetSchema,
    /** Crypto amount to sell, in display units ("12.5" CKB). */
    amount: displayAmountSchema.optional(),
    /** Or: how many dollars' worth of the asset to sell ("10.50"); the crypto amount is worked out. */
    usdAmount: z
      .string()
      .regex(/^(0|[1-9]\d*)(\.\d{1,2})?$/, 'USD amount must be a dollar amount with at most 2 decimals')
      .optional(),
    recipientId: z.uuid(),
    /** How the fiat is sent. NG recipients are always paid by NIP; a US recipient with both rails must choose. */
    rail: z.enum(['nip', 'ach', 'wire'], { error: 'Rail must be nip, ach or wire' }).optional(),
  })
  .refine((body) => (body.amount === undefined) !== (body.usdAmount === undefined), {
    error: 'Send either amount (in the asset) or usdAmount, not both',
    path: ['amount'],
  });

export type OfframpRequest = z.infer<typeof offrampRequestSchema>;

export const offrampIdParamsSchema = z.object({ id: z.uuid() });

export const listOfframpsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  before: z.iso.datetime({ offset: true }).optional(),
});
