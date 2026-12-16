import { formatNumber } from '#/lib/format'
import type { AssetInfo, AssetSymbol } from '#/types/wallet'

export const ASSETS = {
  sUSD: { full: 'sUSD stablecoin', price: 1, decimals: 2, change: 0.01 },
  rUSD: { full: 'rUSD stablecoin', price: 1, decimals: 2, change: -0.02 },
  cWBTC: { full: 'Wrapped Bitcoin', price: 98420, decimals: 6, change: 2.84 },
  CKB: { full: 'Nervos CKB', price: 0.0118, decimals: 2, change: -1.32 },
} as const satisfies Record<AssetSymbol, AssetInfo>

export const ASSET_ORDER = [
  'sUSD',
  'rUSD',
  'cWBTC',
  'CKB',
] as const satisfies readonly AssetSymbol[]

/** Amount used when paying an invoice that has no amount set. */
export const DEFAULT_PAYMENT: Record<AssetSymbol, number> = {
  sUSD: 50,
  rUSD: 50,
  cWBTC: 0.001,
  CKB: 2000,
}

export type Balances = Record<AssetSymbol, number>

export const formatAsset = (n: number, s: AssetSymbol): string =>
  formatNumber(n, ASSETS[s].decimals)

/** "12.50 sUSD" */
export const assetAmount = (n: number, s: AssetSymbol): string =>
  `${formatAsset(n, s)} ${s}`

export const usdValue = (n: number, s: AssetSymbol): number =>
  n * ASSETS[s].price

export const totalUsd = (balances: Balances): number =>
  ASSET_ORDER.reduce((sum, s) => sum + usdValue(balances[s], s), 0)

export const hasAnyAsset = (balances: Balances): boolean =>
  ASSET_ORDER.some((s) => balances[s] > 0)

export const isAssetSymbol = (value: unknown): value is AssetSymbol =>
  ASSET_ORDER.some((s) => s === value)
