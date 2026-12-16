import { z } from 'zod';
import { config } from '../config/index.js';
import { AppError } from '../utils/errors.js';

const TIMEOUT_MS = 30_000;

/**
 * How sure we are that Anchor did NOT act on the request. Money code may only roll back a payout
 * when the outcome is `rejected` (Anchor answered 4xx) or `not_sent` (the connection never opened);
 * `unknown` (5xx, timeout, garbled reply) means the transfer may exist.
 */
export type AnchorFailureOutcome = 'rejected' | 'not_sent' | 'unknown';

export class AnchorError extends AppError {
  constructor(
    readonly operation: string,
    readonly outcome: AnchorFailureOutcome,
    readonly httpStatus: number | null,
    readonly detail: string,
  ) {
    super(502, 'UPSTREAM_ERROR', `Anchor ${operation} failed: ${detail}`);
    this.name = 'AnchorError';
  }
}

export const isAnchorError = (err: unknown): err is AnchorError => err instanceof AnchorError;

const errorBodySchema = z.object({
  errors: z.array(z.object({ detail: z.string().optional(), title: z.string().optional() })).min(1),
});

const describeErrorBody = (body: unknown): string => {
  const parsed = errorBodySchema.safeParse(body);
  if (!parsed.success) return 'no error detail';
  return parsed.data.errors.map((e) => e.detail ?? e.title ?? 'error').join('; ');
};

const transportOutcome = (err: unknown): AnchorFailureOutcome => {
  const cause = err instanceof Error && err.cause instanceof Error ? err.cause : undefined;
  const code = cause && 'code' in cause ? cause.code : undefined;
  return code === 'ECONNREFUSED' || code === 'ENOTFOUND' ? 'not_sent' : 'unknown';
};

const parseText = (text: string): unknown => {
  if (text === '') return null;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

interface AnchorResponse {
  status: number;
  body: unknown;
}

const request = async (
  operation: string,
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
): Promise<AnchorResponse> => {
  let response: Response;
  try {
    response = await fetch(`${config.anchor.baseUrl}${path}`, {
      method,
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'x-anchor-key': config.anchor.apiKey,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'request failed';
    throw new AnchorError(operation, transportOutcome(err), null, reason);
  }
  return { status: response.status, body: parseText(await response.text()) };
};

/** Throws for anything but 2xx; 4xx is a definite rejection, everything else is unknown. */
const expectOk = <T extends z.ZodType>(operation: string, res: AnchorResponse, schema: T): z.infer<T> => {
  if (res.status >= 400) {
    const outcome = res.status < 500 ? 'rejected' : 'unknown';
    throw new AnchorError(operation, outcome, res.status, describeErrorBody(res.body));
  }
  const parsed = schema.safeParse(res.body);
  if (!parsed.success) throw new AnchorError(operation, 'unknown', res.status, 'unexpected response shape');
  return parsed.data;
};

// ---- Banks and name enquiry ----

const bankSchema = z.object({
  id: z.string(),
  attributes: z.object({
    nipCode: z.string(),
    name: z.string(),
    cbnCode: z.string().nullish(),
  }),
});

export interface AnchorBank {
  id: string;
  nipCode: string;
  name: string;
  cbnCode: string | null;
}

export const listBanks = async (): Promise<AnchorBank[]> => {
  const res = await request('list banks', 'GET', '/api/v1/banks');
  const { data } = expectOk('list banks', res, z.object({ data: z.array(bankSchema) }));
  return data.map((bank) => ({
    id: bank.id,
    nipCode: bank.attributes.nipCode.trim(),
    name: bank.attributes.name.trim().replace(/\s+/g, ' '),
    cbnCode: bank.attributes.cbnCode?.trim() || null,
  }));
};

const accountDetailSchema = z.object({
  data: z.object({
    attributes: z.object({
      accountName: z.string(),
      accountNumber: z.string(),
      bank: z.object({ name: z.string(), nipCode: z.string() }),
    }),
  }),
});

export interface ResolvedBankAccount {
  accountName: string;
  accountNumber: string;
  bankName: string;
  bankCode: string;
}

export const resolveBankAccount = async (
  bankCode: string,
  accountNumber: string,
): Promise<ResolvedBankAccount> => {
  const path = `/api/v1/payments/verify-account/${encodeURIComponent(bankCode)}/${encodeURIComponent(accountNumber)}`;
  const res = await request('verify account', 'GET', path);
  const { attributes } = expectOk('verify account', res, accountDetailSchema).data;
  return {
    accountName: attributes.accountName,
    accountNumber: attributes.accountNumber,
    bankName: attributes.bank.name,
    bankCode: attributes.bank.nipCode,
  };
};

// ---- Counterparties ----

const counterpartySchema = z.object({
  data: z.object({
    id: z.string().min(1),
    type: z.string(),
    attributes: z.object({ accountName: z.string() }),
  }),
});

export interface AnchorCounterparty {
  id: string;
  type: 'CounterParty' | 'USCounterParty';
  /** For NG, the name the bank returned (verifyName), which may differ from what we sent. */
  accountName: string;
}

/** Anchor returns the existing counterparty when the same bank account is created again. */
export const createNgCounterparty = async (input: {
  bankCode: string;
  accountNumber: string;
  accountName: string;
}): Promise<AnchorCounterparty> => {
  const res = await request('create counterparty', 'POST', '/api/v1/counterparties', {
    data: {
      type: 'CounterParty',
      attributes: { ...input, verifyName: true },
    },
  });
  const { data } = expectOk('create counterparty', res, counterpartySchema);
  return { id: data.id, type: 'CounterParty', accountName: data.attributes.accountName };
};

export type AnchorBeneficiaryType = 'INDIVIDUAL' | 'BUSINESS';

export interface UsCounterpartyInput {
  accountName: string;
  accountNumber: string;
  /** A US counterparty carries exactly one routing number, so ACH and wire may need one each. */
  routingNumber: string;
  accountType: 'CHECKING' | 'SAVINGS';
  /** Required by Anchor for wires; the beneficiary's email and address go to Fedwire. */
  wire?: {
    beneficiaryType: AnchorBeneficiaryType;
    email: string;
    address: {
      line1: string;
      line2: string | null;
      city: string;
      state: string;
      postalCode: string;
    };
  };
}

export const createUsCounterparty = async (input: UsCounterpartyInput): Promise<AnchorCounterparty> => {
  const wire = input.wire && {
    beneficiaryName: input.accountName,
    beneficiaryType: input.wire.beneficiaryType,
    email: input.wire.email,
    beneficiaryAddress: {
      addressLine_1: input.wire.address.line1,
      addressLine_2: input.wire.address.line2,
      city: input.wire.address.city,
      state: input.wire.address.state,
      postalCode: input.wire.address.postalCode,
      country: 'US',
    },
  };
  const res = await request('create US counterparty', 'POST', '/api/v1/counterparties', {
    data: {
      type: 'USCounterParty',
      attributes: {
        accountName: input.accountName,
        accountNumber: input.accountNumber,
        routingNumber: input.routingNumber,
        accountType: input.accountType,
        ...(wire ? { wire } : {}),
      },
      relationships: {
        customer: { data: { id: config.anchor.customerId, type: 'BusinessCustomer' } },
      },
    },
  });
  const { data } = expectOk('create US counterparty', res, counterpartySchema);
  return { id: data.id, type: 'USCounterParty', accountName: data.attributes.accountName };
};

// ---- Transfers ----

const transferSchema = z.object({
  data: z.object({
    id: z.string().min(1),
    type: z.string(),
    attributes: z.object({
      status: z.string(),
      reference: z.string().nullish(),
      failureReason: z.string().nullish(),
    }),
  }),
});

export interface AnchorTransfer {
  id: string;
  /** Upper-case Anchor status, e.g. PENDING, COMPLETED, FAILED, REVERSED. */
  status: string;
  failureReason: string | null;
}

const toTransfer = (parsed: z.infer<typeof transferSchema>): AnchorTransfer => ({
  id: parsed.data.id,
  status: parsed.data.attributes.status.toUpperCase(),
  failureReason: parsed.data.attributes.failureReason ?? null,
});

export type PayoutRail = 'nip' | 'ach' | 'wire';

const TRANSFER_TYPE: Record<PayoutRail, string> = {
  nip: 'NIPTransfer',
  ach: 'ACHTransfer',
  wire: 'DomesticWireTransfer',
};

export interface InitiateTransferInput {
  rail: PayoutRail;
  currency: 'NGN' | 'USD';
  /** Minor units: kobo or cents. */
  amount: bigint;
  reason: string;
  /** Our unique reference; Anchor rejects a second transfer with the same one. */
  reference: string;
  counterparty: Pick<AnchorCounterparty, 'id' | 'type'>;
  /** ACH only: PPD for consumer accounts, CCD for business accounts. */
  secCode?: 'PPD' | 'CCD';
}

export const initiateTransfer = async (input: InitiateTransferInput): Promise<AnchorTransfer> => {
  if (input.amount <= 0n || input.amount > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new AnchorError('initiate transfer', 'not_sent', null, 'amount out of range');
  }
  const res = await request('initiate transfer', 'POST', '/api/v1/transfers', {
    data: {
      type: TRANSFER_TYPE[input.rail],
      attributes: {
        amount: Number(input.amount),
        currency: input.currency,
        reason: input.reason.slice(0, 99),
        reference: input.reference,
        ...(input.secCode ? { secCode: input.secCode } : {}),
      },
      relationships: {
        account: { data: { id: config.anchor.sourceAccounts[input.currency], type: 'DepositAccount' } },
        counterParty: { data: { id: input.counterparty.id, type: input.counterparty.type } },
      },
    },
  });
  return toTransfer(expectOk('initiate transfer', res, transferSchema));
};

/** Asks Anchor to refresh a pending transfer from its provider, then returns its current state. */
export const verifyTransfer = async (transferId: string): Promise<AnchorTransfer> => {
  const res = await request(
    'verify transfer',
    'GET',
    `/api/v1/transfers/verify/${encodeURIComponent(transferId)}`,
  );
  return toTransfer(expectOk('verify transfer', res, transferSchema));
};

/** Undefined when Anchor has no transfer with this reference (it answers 404). */
export const findTransferByReference = async (reference: string): Promise<AnchorTransfer | undefined> => {
  const res = await request(
    'find transfer by reference',
    'GET',
    `/api/v1/transfers/by-reference/${encodeURIComponent(reference)}`,
  );
  if (res.status === 404) return undefined;
  return toTransfer(expectOk('find transfer by reference', res, transferSchema));
};

/** Anchor answers 400 "Transfer with reference … already exists" to a repeated reference. */
export const isDuplicateReference = (err: unknown): boolean =>
  isAnchorError(err) && err.outcome === 'rejected' && /already exists/i.test(err.detail);
