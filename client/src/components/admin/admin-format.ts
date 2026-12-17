import { toNumber } from '#/lib/api-assets'
import { ngn, usd } from '#/lib/format'
import type { DecimalString, IsoDate } from '#/types/api'
import type { AssetSymbol, DisplayCurrency } from '#/types/wallet'

export const ASSET_BAR_COLORS: Record<AssetSymbol, string> = {
  sUSD: '#2775ca',
  rUSD: '#0f9e78',
  cWBTC: '#f7931a',
  CKB: '#3cc68a',
}

export const formatAdminFiat = (
  valueUsd: DecimalString | null,
  valueNgn: DecimalString | null,
  currency: DisplayCurrency,
): string => {
  if (currency === 'USD') {
    const num = toNumber(valueUsd)
    return num === null ? '$—' : usd(num)
  }
  const num = toNumber(valueNgn)
  return num === null ? '₦—' : ngn(num)
}

export const formatAdminSecondaryFiat = (
  valueUsd: DecimalString | null,
  valueNgn: DecimalString | null,
  currency: DisplayCurrency,
): string | null => {
  if (currency === 'USD') {
    const num = toNumber(valueNgn)
    return num === null ? null : ngn(num)
  }
  const num = toNumber(valueUsd)
  return num === null ? null : usd(num)
}

export const formatShortDate = (iso: IsoDate): string =>
  new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })

export const formatCompactDateTime = (iso: IsoDate): string =>
  new Date(iso).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
