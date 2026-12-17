import { fromApiAsset, toNumber } from '#/lib/api-assets'
import { formatNumber } from '#/lib/format'
import type { WalletTotal } from '#/types/api'
import type { AssetInfo, AssetSymbol } from '#/types/wallet'

export const ASSETS = {
  sUSD: { full: 'sUSD stablecoin', decimals: 2 },
  rUSD: { full: 'rUSD stablecoin', decimals: 2 },
  cWBTC: { full: 'Wrapped Bitcoin', decimals: 6 },
  CKB: { full: 'Nervos CKB', decimals: 2 },
} as const satisfies Record<AssetSymbol, AssetInfo>

export const ASSET_ORDER = [
  'sUSD',
  'rUSD',
  'cWBTC',
  'CKB',
] as const satisfies readonly AssetSymbol[]

export type Balances = Record<AssetSymbol, number>

const EMPTY_BALANCES: Balances = { sUSD: 0, rUSD: 0, cWBTC: 0, CKB: 0 }

export const balancesOf = (total: WalletTotal): Balances =>
  total.assets.reduce<Balances>(
    (balances, a) => ({
      ...balances,
      [fromApiAsset(a.asset)]: toNumber(a.amount) ?? 0,
    }),
    EMPTY_BALANCES,
  )

export const formatAsset = (n: number, s: AssetSymbol): string =>
  formatNumber(n, ASSETS[s].decimals)

/** "12.50 sUSD" */
export const assetAmount = (n: number, s: AssetSymbol): string =>
  `${formatAsset(n, s)} ${s}`

export const hasAnyAsset = (balances: Balances): boolean =>
  ASSET_ORDER.some((s) => balances[s] > 0)

/** Orders assets with non-zero balances first, highest fiat value (then balance) first. */
export const sortAssetsByBalance = (
  balances: Balances | undefined,
  prices?: Readonly<Record<AssetSymbol, number | null>>,
): readonly AssetSymbol[] => {
  if (!balances) return ASSET_ORDER
  return [...ASSET_ORDER].sort((a, b) => {
    const balA = balances[a]
    const balB = balances[b]
    const hasA = balA > 0 ? 1 : 0
    const hasB = balB > 0 ? 1 : 0
    if (hasA !== hasB) return hasB - hasA

    const usdA = balA * (prices?.[a] ?? 0)
    const usdB = balB * (prices?.[b] ?? 0)
    if (usdA !== usdB) return usdB - usdA

    return balB - balA
  })
}

export const isAssetSymbol = (value: unknown): value is AssetSymbol =>
  ASSET_ORDER.some((s) => s === value)
