import type { Request, Response } from 'express';
import { requireAuth } from '../../middleware/authenticate.js';
import { parse } from '../../utils/validation.js';
import {
  createRecipientSchema,
  listRecipientsQuerySchema,
  recipientIdParamsSchema,
  updateRecipientSchema,
} from './recipients.schemas.js';
import {
  createRecipient,
  deleteRecipient,
  getRecipient,
  listRecipients,
  renameRecipient,
  type Recipient,
} from './recipients.service.js';

interface BankDetailsBase {
  accountHolderName: string;
  bankName: string;
  accountNumber: string;
}

export type RecipientResponse = {
  id: string;
  nickname: string;
  currency: string;
  createdAt: string;
  updatedAt: string;
} & (
  | { country: 'NG'; bankDetails: BankDetailsBase & { bankCode: string } }
  | {
      country: 'US';
      bankDetails: BankDetailsBase & {
        holderType: 'individual' | 'business';
        email: string | null;
        ach: { routingNumber: string; accountType: 'checking' | 'savings' } | null;
        wire: { routingNumber: string } | null;
        address: {
          line1: string;
          line2: string | null;
          city: string;
          state: string;
          postalCode: string;
        } | null;
      };
    }
);

const toUsAddress = (
  r: Recipient,
): Extract<RecipientResponse, { country: 'US' }>['bankDetails']['address'] =>
  r.addressLine1 && r.city && r.state && r.postalCode
    ? { line1: r.addressLine1, line2: r.addressLine2, city: r.city, state: r.state, postalCode: r.postalCode }
    : null;

const toRecipientResponse = (r: Recipient): RecipientResponse => {
  const common = {
    id: r.id,
    nickname: r.nickname,
    currency: r.currency,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
  const base = {
    accountHolderName: r.accountHolderName,
    bankName: r.bankName,
    accountNumber: r.accountNumber,
  };
  if (r.country === 'NG') {
    return { ...common, country: 'NG', bankDetails: { ...base, bankCode: r.bankCode ?? '' } };
  }
  return {
    ...common,
    country: 'US',
    bankDetails: {
      ...base,
      holderType: r.holderType,
      email: r.email,
      ach:
        r.achRoutingNumber && r.achAccountType
          ? { routingNumber: r.achRoutingNumber, accountType: r.achAccountType }
          : null,
      wire: r.wireRoutingNumber ? { routingNumber: r.wireRoutingNumber } : null,
      address: toUsAddress(r),
    },
  };
};

export const postRecipient = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const input = parse(createRecipientSchema, req.body);
  res.status(201).json(toRecipientResponse(await createRecipient(userId, input)));
};

export const getRecipients = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const query = parse(listRecipientsQuerySchema, req.query);
  const recipients = await listRecipients(userId, { country: query.country });
  res.json({ recipients: recipients.map(toRecipientResponse) });
};

export const getRecipientById = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const { id } = parse(recipientIdParamsSchema, req.params);
  res.json(toRecipientResponse(await getRecipient(userId, id)));
};

export const patchRecipient = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const { id } = parse(recipientIdParamsSchema, req.params);
  const { nickname } = parse(updateRecipientSchema, req.body);
  res.json(toRecipientResponse(await renameRecipient(userId, id, nickname)));
};

export const removeRecipient = async (req: Request, res: Response): Promise<void> => {
  const { userId } = requireAuth(req);
  const { id } = parse(recipientIdParamsSchema, req.params);
  await deleteRecipient(userId, id);
  res.status(204).end();
};
