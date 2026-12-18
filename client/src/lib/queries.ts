import { queryOptions } from '@tanstack/react-query'
import type { QueryKey } from '@tanstack/react-query'
import {
  isLiveDeposit,
  isLiveL1Deposit,
  isLiveOfframp,
  isLiveTransfer,
} from '#/lib/activity'
import {
  getAdminOverview,
  getAdminUserDetail,
  listAdminUsers,
} from '#/lib/http_requests/admin.request'
import {
  listNgBanks,
  resolveNgAccount,
} from '#/lib/http_requests/banks.request'
import {
  getDeposit,
  getL1Deposit,
  getL1DepositAddress,
  listDeposits,
  listL1Deposits,
} from '#/lib/http_requests/deposits.request'
import {
  getFaucetClaim,
  getFaucetStatus,
  listFaucetClaims,
} from '#/lib/http_requests/faucet.request'
import {
  getOfframp,
  listOfframps,
  quoteOfframp,
} from '#/lib/http_requests/offramps.request'
import { getPaymentLink } from '#/lib/http_requests/payment-links.request'
import { getRates } from '#/lib/http_requests/prices.request'
import { ApiError } from '#/lib/http-client'
import { listRecipients } from '#/lib/http_requests/recipients.request'
import {
  getTransfer,
  listTransfers,
  previewOnchain,
} from '#/lib/http_requests/transfers.request'
import { getMe } from '#/lib/http_requests/users.request'
import { getWalletTotal } from '#/lib/http_requests/wallet.request'
import { queryClient } from '#/lib/query-client'
import { useActivityStore } from '#/stores/activity-store'
import { useUserStore } from '#/stores/user-store'
import { useWalletStore } from '#/stores/wallet-store'
import type {
  AdminUsersQuery,
  L1Deposit,
  OfframpInput,
  OnchainPreview,
  OnchainPreviewInput,
} from '#/types/api'
import type { AssetSymbol } from '#/types/wallet'
import { toApiAsset, toNumber } from '#/lib/api-assets'

/** Newest items fetched per activity source. */
export const ACTIVITY_LIMIT = 100

/** While something is in flight, check often; otherwise now and then. */
const LIVE_POLL_MS = 4_000
const IDLE_POLL_MS = 30_000
/** A transaction open in the sheet is watched more closely. */
const DETAIL_POLL_MS = 2_500

const ACTIVITY_KEY = ['activity'] as const
const WALLET_TOTAL_KEY = ['wallet', 'total'] as const
export const FAUCET_STATUS_KEY = ['faucet', 'status'] as const

/** After money moves: balances and every activity list are out of date. */
export const refreshMoney = async (): Promise<void> => {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ACTIVITY_KEY }),
    queryClient.invalidateQueries({ queryKey: WALLET_TOTAL_KEY }),
  ])
}

/** Pull-to-refresh on mobile: actively refetches balances, activity, rates and profile. */
export const refreshWalletData = async (): Promise<void> => {
  await Promise.allSettled([
    queryClient.refetchQueries({ queryKey: WALLET_TOTAL_KEY, type: 'active' }),
    queryClient.refetchQueries({ queryKey: ACTIVITY_KEY, type: 'active' }),
    queryClient.refetchQueries({ queryKey: FAUCET_STATUS_KEY, type: 'active' }),
    queryClient.refetchQueries({ queryKey: ['rates'], type: 'active' }),
    queryClient.refetchQueries({ queryKey: ['me'], type: 'active' }),
  ])
}

/** Fetches one resource and refreshes balances and lists when its status moved. */
const watchStatus = async <T extends { readonly status: string }>(
  key: QueryKey,
  fetch: () => Promise<T>,
): Promise<T> => {
  const previous = queryClient.getQueryData<T>(key)
  const next = await fetch()
  if (previous && previous.status !== next.status) void refreshMoney()
  return next
}

/* ---------- account & prices ---------- */

export const meQuery = queryOptions({
  queryKey: ['me'],
  queryFn: async () => {
    const me = await getMe()
    useUserStore.getState().setProfile(me)
    useWalletStore.getState().setOwner(me.id)
    useActivityStore.getState().setOwner(me.id)
    return me
  },
  staleTime: 30_000,
})

export const ratesQuery = queryOptions({
  queryKey: ['rates'],
  queryFn: async () => {
    const rates = await getRates()
    useWalletStore.getState().setRates(rates, Date.now())
    return rates
  },
  staleTime: 30_000,
  refetchInterval: 60_000,
})

export const walletTotalQuery = queryOptions({
  queryKey: WALLET_TOTAL_KEY,
  queryFn: async () => {
    const total = await getWalletTotal()
    useWalletStore.getState().setWalletTotal(total, Date.now())
    return total
  },
  refetchInterval: IDLE_POLL_MS,
})

/* ---------- activity lists ---------- */

export const depositsQuery = queryOptions({
  queryKey: [...ACTIVITY_KEY, 'deposits'],
  queryFn: async () => {
    const deposits = await listDeposits({ limit: ACTIVITY_LIMIT })
    useActivityStore.getState().setDeposits(deposits, Date.now())
    return deposits
  },
  refetchInterval: (query) =>
    query.state.data?.some(isLiveDeposit) ? LIVE_POLL_MS : IDLE_POLL_MS,
})

/** The server has L1 turned off (no L1_WALLET_SEED): there is nothing to list. */
export const isL1Off = (error: unknown): boolean =>
  error instanceof ApiError && error.code === 'SERVICE_UNAVAILABLE'

export const l1DepositsQuery = queryOptions({
  queryKey: [...ACTIVITY_KEY, 'l1-deposits'],
  queryFn: async (): Promise<readonly L1Deposit[]> => {
    const deposits = await listL1Deposits({ limit: ACTIVITY_LIMIT }).catch(
      (error: unknown) => {
        if (isL1Off(error)) return []
        throw error
      },
    )
    useActivityStore.getState().setL1Deposits(deposits, Date.now())
    return deposits
  },
  refetchInterval: (query) =>
    query.state.data?.some(isLiveL1Deposit) ? LIVE_POLL_MS : IDLE_POLL_MS,
})

export const transfersQuery = queryOptions({
  queryKey: [...ACTIVITY_KEY, 'transfers'],
  queryFn: async () => {
    const transfers = await listTransfers({ limit: ACTIVITY_LIMIT })
    useActivityStore.getState().setTransfers(transfers, Date.now())
    return transfers
  },
  refetchInterval: (query) =>
    query.state.data?.some(isLiveTransfer) ? LIVE_POLL_MS : IDLE_POLL_MS,
})

export const offrampsQuery = queryOptions({
  queryKey: [...ACTIVITY_KEY, 'offramps'],
  queryFn: async () => {
    const offramps = await listOfframps({ limit: ACTIVITY_LIMIT })
    useActivityStore.getState().setOfframps(offramps, Date.now())
    return offramps
  },
  refetchInterval: (query) =>
    query.state.data?.some(isLiveOfframp) ? LIVE_POLL_MS : IDLE_POLL_MS,
})

export const faucetClaimsQuery = queryOptions({
  queryKey: [...ACTIVITY_KEY, 'faucet-claims'],
  queryFn: async () => {
    const claims = await listFaucetClaims({ limit: ACTIVITY_LIMIT })
    useActivityStore.getState().setFaucetClaims(claims, Date.now())
    return claims
  },
  refetchInterval: IDLE_POLL_MS,
})

export const faucetStatusQuery = queryOptions({
  queryKey: FAUCET_STATUS_KEY,
  queryFn: getFaucetStatus,
  staleTime: 10_000,
  refetchInterval: IDLE_POLL_MS,
})

/* ---------- single transactions ---------- */

export const depositQuery = (id: string) => {
  const queryKey = ['deposit', id] as const
  return queryOptions({
    queryKey,
    queryFn: async () => {
      const deposit = await watchStatus(queryKey, () => getDeposit(id))
      useActivityStore.getState().upsertDeposit(deposit, Date.now())
      return deposit
    },
    refetchInterval: (query) =>
      query.state.data && isLiveDeposit(query.state.data)
        ? DETAIL_POLL_MS
        : false,
  })
}

export const l1DepositQuery = (id: string) => {
  const queryKey = ['l1-deposit', id] as const
  return queryOptions({
    queryKey,
    queryFn: async () => {
      const deposit = await watchStatus(queryKey, () => getL1Deposit(id))
      useActivityStore.getState().upsertL1Deposit(deposit, Date.now())
      return deposit
    },
    refetchInterval: (query) =>
      query.state.data && isLiveL1Deposit(query.state.data)
        ? DETAIL_POLL_MS
        : false,
  })
}

export const transferQuery = (id: string) => {
  const queryKey = ['transfer', id] as const
  return queryOptions({
    queryKey,
    queryFn: async () => {
      const transfer = await watchStatus(queryKey, () => getTransfer(id))
      useActivityStore.getState().upsertTransfer(transfer, Date.now())
      return transfer
    },
    refetchInterval: (query) =>
      query.state.data && isLiveTransfer(query.state.data)
        ? DETAIL_POLL_MS
        : false,
  })
}

export const offrampQuery = (id: string) => {
  const queryKey = ['offramp', id] as const
  return queryOptions({
    queryKey,
    queryFn: async () => {
      const offramp = await watchStatus(queryKey, () => getOfframp(id))
      useActivityStore.getState().upsertOfframp(offramp, Date.now())
      return offramp
    },
    refetchInterval: (query) =>
      query.state.data && isLiveOfframp(query.state.data)
        ? DETAIL_POLL_MS
        : false,
  })
}

export const faucetClaimQuery = (id: string) => {
  const queryKey = ['faucet-claim', id] as const
  return queryOptions({
    queryKey,
    queryFn: async () => {
      const claim = await getFaucetClaim(id)
      useActivityStore.getState().upsertFaucetClaim(claim, Date.now())
      return claim
    },
    staleTime: Infinity,
  })
}

/* ---------- L1 (CKB testnet) ---------- */

/** The user's own deposit address; it never changes, so it is fetched once. */
/**
 * The address never changes, but every fetch also tells the server the user is looking at it, which
 * puts the address on the fast deposit scan for a while. So it refetches each time the deposit screen
 * opens (the cached address shows meanwhile) and every few minutes while it stays open.
 */
export const l1AddressQuery = queryOptions({
  queryKey: ['l1-address'],
  queryFn: getL1DepositAddress,
  staleTime: 0,
  refetchOnWindowFocus: false,
  retry: (failureCount, error) => !isL1Off(error) && failureCount < 2,
})

/** Address check and, with an amount, the network fee and minimum for an L1 withdrawal. */
export const onchainPreviewQuery = (input: OnchainPreviewInput) =>
  queryOptions({
    queryKey: ['onchain-preview', input],
    queryFn: ({ signal }) => previewOnchain(input, signal),
    staleTime: 15_000,
  })

/**
 * The CKB network fee last quoted for sending `asset` to `address`, in display units; 0 when none
 * has been quoted yet. The fee hardly depends on the amount, so any recent quote will do.
 */
export const cachedOnchainFee = (
  asset: AssetSymbol,
  address: string,
): number => {
  const apiAsset = toApiAsset(asset)
  const quotes = queryClient.getQueriesData<OnchainPreview>({
    queryKey: ['onchain-preview'],
  })
  const fees = quotes.flatMap(([, data]) =>
    data &&
    data.asset === apiAsset &&
    data.address === address &&
    data.fee !== null
      ? [toNumber(data.fee) ?? 0]
      : [],
  )
  return fees.length ? Math.max(...fees) : 0
}

/* ---------- recipients & banks ---------- */

export const recipientsQuery = queryOptions({
  queryKey: ['recipients'],
  queryFn: () => listRecipients(),
})

export const ngBanksQuery = queryOptions({
  queryKey: ['banks', 'ng'],
  queryFn: listNgBanks,
  staleTime: 6 * 60 * 60_000,
})

export const ngAccountQuery = (bankCode: string, accountNumber: string) =>
  queryOptions({
    queryKey: ['banks', 'ng', 'resolve', bankCode, accountNumber],
    queryFn: ({ signal }) => resolveNgAccount(bankCode, accountNumber, signal),
    staleTime: Infinity,
  })

/* ---------- bank withdrawal quote ---------- */

export const offrampQuoteQuery = (input: OfframpInput) =>
  queryOptions({
    queryKey: ['offramp-quote', input],
    queryFn: ({ signal }) => quoteOfframp(input, signal),
    staleTime: 20_000,
  })

/* ---------- public payment link ---------- */

export const paymentLinkQuery = (shortId: string) =>
  queryOptions({
    queryKey: ['payment-link', shortId] as const,
    queryFn: () => getPaymentLink(shortId),
    staleTime: 0,
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 404) && failureCount < 2,
    refetchInterval: (query) => {
      const link = query.state.data
      if (!link || link.status !== 'open') return false
      return Date.parse(link.expiresAt) > Date.now() ? DETAIL_POLL_MS : false
    },
  })

/* ---------- admin ---------- */

const ADMIN_KEY = ['admin'] as const

const shouldRetryAdmin = (failureCount: number, error: unknown): boolean =>
  !(
    error instanceof ApiError &&
    (error.status === 401 || error.status === 403 || error.status === 404)
  ) && failureCount < 2

export const adminOverviewQuery = queryOptions({
  queryKey: [...ADMIN_KEY, 'overview'] as const,
  queryFn: ({ signal }) => getAdminOverview(signal),
  staleTime: 15_000,
  refetchInterval: 60_000,
  retry: shouldRetryAdmin,
})

export const adminUsersQuery = (params: AdminUsersQuery) =>
  queryOptions({
    queryKey: [...ADMIN_KEY, 'users', params] as const,
    queryFn: ({ signal }) => listAdminUsers(params, signal),
    staleTime: 15_000,
    retry: shouldRetryAdmin,
  })

export const adminUserDetailQuery = (userId: string) =>
  queryOptions({
    queryKey: [...ADMIN_KEY, 'user', userId] as const,
    queryFn: ({ signal }) => getAdminUserDetail(userId, signal),
    staleTime: 10_000,
    retry: shouldRetryAdmin,
  })

export const invalidateAdminQueries = async (
  userId?: string,
): Promise<void> => {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: [...ADMIN_KEY, 'overview'] }),
    queryClient.invalidateQueries({ queryKey: [...ADMIN_KEY, 'users'] }),
    ...(userId
      ? [
          queryClient.invalidateQueries({
            queryKey: [...ADMIN_KEY, 'user', userId],
          }),
        ]
      : []),
  ])
}
