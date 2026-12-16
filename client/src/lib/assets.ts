import { formatNumber } from '#/lib/format'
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

export const formatAsset = (n: number, s: AssetSymbol): string =>
  formatNumber(n, ASSETS[s].decimals)

/** "12.50 sUSD" */
export const assetAmount = (n: number, s: AssetSymbol): string =>
  `${formatAsset(n, s)} ${s}`

export const hasAnyAsset = (balances: Balances): boolean =>
  ASSET_ORDER.some((s) => balances[s] > 0)

export const isAssetSymbol = (value: unknown): value is AssetSymbol =>
  ASSET_ORDER.some((s) => s === value)
