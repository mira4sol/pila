import { z } from 'zod';

/** 50 states, DC, the inhabited territories and the military "states" (USPS codes). */
const US_STATE_CODES = [
  'AL',
  'AK',
  'AZ',
  'AR',
  'CA',
  'CO',
  'CT',
  'DE',
  'FL',
  'GA',
  'HI',
  'ID',
  'IL',
  'IN',
  'IA',
  'KS',
  'KY',
  'LA',
  'ME',
  'MD',
  'MA',
  'MI',
  'MN',
  'MS',
  'MO',
  'MT',
  'NE',
  'NV',
  'NH',
  'NJ',
  'NM',
  'NY',
  'NC',
  'ND',
  'OH',
  'OK',
  'OR',
  'PA',
  'RI',
  'SC',
  'SD',
  'TN',
  'TX',
  'UT',
  'VT',
  'VA',
  'WA',
  'WV',
  'WI',
  'WY',
  'DC',
  'AS',
  'GU',
  'MP',
  'PR',
  'VI',
  'AA',
  'AE',
  'AP',
] as const;

const ROUTING_WEIGHTS = [3, 7, 1, 3, 7, 1, 3, 7, 1] as const;

/**
 * ABA routing number: 9 digits, a valid Federal Reserve prefix (00-12 banks, 21-32 thrifts,
 * 61-72 electronic, 80 traveler's cheques) and the 3-7-1 checksum.
 */
export const isValidAbaRoutingNumber = (value: string): boolean => {
  if (!/^\d{9}$/.test(value)) return false;
  const prefix = Number(value.slice(0, 2));
  const validPrefix =
    prefix <= 12 || (prefix >= 21 && prefix <= 32) || (prefix >= 61 && prefix <= 72) || prefix === 80;
  if (!validPrefix) return false;
  const sum = ROUTING_WEIGHTS.reduce((total, weight, i) => total + Number(value[i]) * weight, 0);
  return sum % 10 === 0;
};

const PERSON_OR_BUSINESS_NAME = /^[\p{L}\p{M}0-9][\p{L}\p{M}0-9 .,'&()/-]*$/u;

export const nicknameSchema = z
  .string()
  .trim()
  .min(1, 'Nickname is required')
  .max(50, 'Nickname must be at most 50 characters');

const accountHolderNameSchema = z
  .string()
  .trim()
  .min(2, 'Account holder name must be at least 2 characters')
  .max(100, 'Account holder name must be at most 100 characters')
  .regex(PERSON_OR_BUSINESS_NAME, 'Account holder name contains invalid characters');

const bankNameSchema = z
  .string()
  .trim()
  .min(2, 'Bank name must be at least 2 characters')
  .max(100, 'Bank name must be at most 100 characters');

const routingNumberSchema = z
  .string()
  .trim()
  .refine(isValidAbaRoutingNumber, 'Routing number must be a valid 9-digit ABA routing number');

const ngRecipientSchema = z.strictObject({
  country: z.literal('NG'),
  nickname: nicknameSchema,
  accountHolderName: accountHolderNameSchema,
  /** Optional: the name from the bank list for this code is stored. */
  bankName: bankNameSchema.optional(),
  /** NIP institution code from GET /v1/banks/ng (e.g. 000014 for Access Bank). */
  bankCode: z
    .string()
    .trim()
    .regex(/^\d{5,6}$/, 'Bank code must be the 5 or 6-digit NIP code from the bank list'),
  accountNumber: z
    .string()
    .trim()
    .regex(/^\d{10}$/, 'Nigerian account number (NUBAN) must be exactly 10 digits'),
});

const usAddressSchema = z.strictObject({
  line1: z.string().trim().min(1, 'Address line 1 is required').max(100),
  line2: z.string().trim().max(100).optional(),
  city: z.string().trim().min(1, 'City is required').max(60),
  state: z
    .string()
    .trim()
    .toUpperCase()
    .pipe(z.enum(US_STATE_CODES, { error: 'State must be a 2-letter USPS code' })),
  postalCode: z
    .string()
    .trim()
    .regex(/^\d{5}(-\d{4})?$/, 'ZIP code must be 5 digits or ZIP+4'),
});

const usRecipientSchema = z
  .strictObject({
    country: z.literal('US'),
    nickname: nicknameSchema,
    accountHolderName: accountHolderNameSchema,
    /** Sets the wire beneficiary type and the ACH SEC code (PPD for individuals, CCD for businesses). */
    holderType: z
      .enum(['individual', 'business'], { error: 'Holder type must be individual or business' })
      .default('individual'),
    bankName: bankNameSchema,
    accountNumber: z
      .string()
      .trim()
      .regex(/^\d{4,17}$/, 'US account number must be 4 to 17 digits'),
    /** Beneficiary email; required when wire details are given. */
    email: z.email('Email must be a valid email address').max(254).optional(),
    ach: z
      .strictObject({
        routingNumber: routingNumberSchema,
        accountType: z.enum(['checking', 'savings'], { error: 'Account type must be checking or savings' }),
      })
      .optional(),
    wire: z.strictObject({ routingNumber: routingNumberSchema }).optional(),
    /** Beneficiary address; required when wire details are given. */
    address: usAddressSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.ach && !value.wire) {
      ctx.addIssue({
        code: 'custom',
        path: ['ach'],
        message: 'Provide ACH details, wire details, or both',
      });
    }
    if (value.wire && !value.address) {
      ctx.addIssue({
        code: 'custom',
        path: ['address'],
        message: 'Beneficiary address is required for wire transfers',
      });
    }
    if (value.wire && !value.email) {
      ctx.addIssue({
        code: 'custom',
        path: ['email'],
        message: 'Beneficiary email is required for wire transfers',
      });
    }
  });

export const createRecipientSchema = z.discriminatedUnion('country', [ngRecipientSchema, usRecipientSchema], {
  error: 'Country must be NG or US',
});

export type CreateRecipientInput = z.infer<typeof createRecipientSchema>;
export type NgRecipientInput = z.infer<typeof ngRecipientSchema>;
export type UsRecipientInput = z.infer<typeof usRecipientSchema>;

export const updateRecipientSchema = z.strictObject({ nickname: nicknameSchema });

export const recipientIdParamsSchema = z.object({ id: z.uuid() });

export const listRecipientsQuerySchema = z.object({
  country: z.enum(['NG', 'US'], { error: 'Country must be NG or US' }).optional(),
});
