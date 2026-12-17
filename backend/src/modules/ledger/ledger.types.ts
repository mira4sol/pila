import type { AssetSymbol } from '../../config/assets.js';
import type { AccountType, EntryDirection, LedgerTransaction, LedgerTxType } from '../../db/schema.js';

export interface PostingInput {
  accountId: string;
  direction: EntryDirection;
  amount: bigint;
}

export interface PostLedgerTransactionInput {
  type: LedgerTxType;
  asset: AssetSymbol;
  /** Globally unique; a repeat post with the same key is a no-op that returns the original transaction. */
  referenceKey: string;
  metadata?: Record<string, unknown>;
  entries: PostingInput[];
}

export interface PostLedgerTransactionResult {
  transaction: LedgerTransaction;
  created: boolean;
}

export interface SystemAccountRef {
  type: Exclude<AccountType, 'user'>;
  asset: AssetSymbol;
}

export interface UserAccountRef {
  type: 'user';
  asset: AssetSymbol;
  userId: string;
}

export type AccountRef = SystemAccountRef | UserAccountRef;

/**
 * node_float is an asset (debit-normal): what Pila custodies for users, in Fiber channels and in the
 * L1 wallet alike, so a deposit on one rail can be withdrawn on the other.
 * user, pending_outbound and fees are credit-normal. fees is a clearing account: routing fees are
 * charged into it on settle and paid out of node_float in the same DB transaction. treasury is
 * crypto Pila owns outright: what users sold to us in an off-ramp once the fiat payout completed.
 */
export const NORMAL_SIDE: Record<AccountType, EntryDirection> = {
  node_float: 'debit',
  fees: 'credit',
  user: 'credit',
  pending_outbound: 'credit',
  treasury: 'credit',
};
