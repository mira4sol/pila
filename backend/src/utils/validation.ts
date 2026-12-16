import { z } from 'zod';
import { ASSET_SYMBOLS } from '../config/assets.js';
import { badRequest } from './errors.js';

export const parse = <T extends z.ZodType>(schema: T, data: unknown): z.infer<T> => {
  const result = schema.safeParse(data);
  if (!result.success) throw badRequest('Invalid request', z.flattenError(result.error));
  return result.data;
};

export const assetSchema = z.enum(ASSET_SYMBOLS, { error: 'Unsupported asset' });

/** Display-unit decimal string; converted to base units with the asset's decimals via utils/money. */
export const displayAmountSchema = z
  .string()
  .regex(/^(0|[1-9]\d*)(\.\d+)?$/, 'Amount must be a decimal string');
