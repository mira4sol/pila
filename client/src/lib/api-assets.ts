import type { ApiAssetSymbol } from '#/types/api'
import type { AssetSymbol } from '#/types/wallet'

const TO_API = {
  sUSD: 'SUSD',
  rUSD: 'RUSD',
  cWBTC: 'cWBTC',
  CKB: 'CKB',
} as const satisfies Record<AssetSymbol, ApiAssetSymbol>

const FROM_API = {
  SUSD: 'sUSD',
  RUSD: 'rUSD',
  cWBTC: 'cWBTC',
  CKB: 'CKB',
} as const satisfies Record<ApiAssetSymbol, AssetSymbol>

const API_ASSET_SYMBOLS = [
  'SUSD',
  'RUSD',
  'cWBTC',
  'CKB',
] as const satisfies readonly ApiAssetSymbol[]

export const isApiAssetSymbol = (value: unknown): value is ApiAssetSymbol =>
  API_ASSET_SYMBOLS.some((symbol) => symbol === value)

/** The app shows sUSD / rUSD; the API names them SUSD / RUSD. */
export const toApiAsset = (asset: AssetSymbol): ApiAssetSymbol => TO_API[asset]

export const fromApiAsset = (asset: ApiAssetSymbol): AssetSymbol =>
  FROM_API[asset]

/**
 * A typed amount ("5.", ".5") as the API's decimal string ("5", "0.5").
 * The input is already digits and one dot (see sanitizeAmount).
 */
export const toApiAmount = (value: string): string => {
  const trimmed = value.trim().replace(/\.$/, '')
  return trimmed.startsWith('.') ? `0${trimmed}` : trimmed
}

/** API decimal string → number, for display and checks only (never sent back). */
export const toNumber = (value: string | null | undefined): number | null => {
  if (value == null) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}
