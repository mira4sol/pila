import { isAnchorError, listBanks, resolveBankAccount, type AnchorBank } from '../../anchor/client.js';
import { AppError, invalidDestination, notFound } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';

export interface NgBank {
  /** NIP institution code: what Anchor and NIBSS route on, and what recipients store as bankCode. */
  code: string;
  name: string;
  cbnCode: string | null;
}

const CACHE_MS = 24 * 60 * 60 * 1000;

let cache: { banks: NgBank[]; byCode: Map<string, NgBank>; fetchedAt: number } | undefined;
let inFlight: Promise<void> | undefined;

const toNgBank = (bank: AnchorBank): NgBank => ({
  code: bank.nipCode,
  name: bank.name,
  cbnCode: bank.cbnCode,
});

const refresh = (): Promise<void> => {
  inFlight ??= listBanks()
    .then((anchorBanks) => {
      const banks = anchorBanks.map(toNgBank).sort((a, b) => a.name.localeCompare(b.name));
      cache = { banks, byCode: new Map(banks.map((bank) => [bank.code, bank])), fetchedAt: Date.now() };
    })
    .finally(() => {
      inFlight = undefined;
    });
  return inFlight;
};

/** The list rarely changes, so a failed refresh keeps serving the previous one. */
const loadBanks = async (): Promise<NonNullable<typeof cache>> => {
  if (!cache || Date.now() - cache.fetchedAt >= CACHE_MS) {
    try {
      await refresh();
    } catch (err) {
      if (!cache) throw err;
      logger.warn(
        { err: err instanceof Error ? err.message : String(err) },
        'Bank list refresh failed; serving cached list',
      );
    }
  }
  if (!cache) throw new Error('Bank list unavailable');
  return cache;
};

export const listNgBanks = async (): Promise<NgBank[]> => (await loadBanks()).banks;

export const findNgBank = async (code: string): Promise<NgBank | undefined> =>
  (await loadBanks()).byCode.get(code);

export interface ResolvedNgAccount {
  accountName: string;
  accountNumber: string;
  bank: NgBank;
}

/** Name enquiry: the account holder's name as the bank reports it. */
export const resolveNgAccount = async (
  bankCode: string,
  accountNumber: string,
): Promise<ResolvedNgAccount> => {
  const bank = await findNgBank(bankCode);
  if (!bank) throw notFound('Unknown bank code');
  try {
    const resolved = await resolveBankAccount(bankCode, accountNumber);
    return { accountName: resolved.accountName, accountNumber: resolved.accountNumber, bank };
  } catch (err) {
    if (isAnchorError(err) && err.outcome === 'rejected') {
      throw invalidDestination('This account number could not be found at the selected bank');
    }
    if (isAnchorError(err))
      throw new AppError(502, 'UPSTREAM_ERROR', 'Bank name enquiry is unavailable, try again');
    throw err;
  }
};
