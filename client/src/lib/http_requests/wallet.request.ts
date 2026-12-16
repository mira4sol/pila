import { http } from '#/lib/http-client'
import type {
  ApiAssetSymbol,
  PageParams,
  WalletBalance,
  WalletTotal,
  WalletTransactionsPage,
} from '#/types/api'

/** GET /v1/wallet/balances */
export const getBalances = async (): Promise<readonly WalletBalance[]> =>
  (await http.get<{ balances: WalletBalance[] }>('/wallet/balances')).data
    .balances

/** GET /v1/wallet/total: balances with prices and the total in USD and NGN. */
export const getWalletTotal = async (): Promise<WalletTotal> =>
  (await http.get<WalletTotal>('/wallet/total')).data

/** GET /v1/wallet/transactions: ledger entries, newest first. */
export const getWalletTransactions = async (
  params: PageParams & { readonly asset?: ApiAssetSymbol } = {},
): Promise<WalletTransactionsPage> =>
  (await http.get<WalletTransactionsPage>('/wallet/transactions', { params }))
    .data
