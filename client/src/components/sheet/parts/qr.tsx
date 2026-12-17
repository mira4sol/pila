import { useMemo } from 'react'
import { AssetIcon } from '#/components/assets/asset-icon'
import { qrMatrix } from '#/lib/qr'
import type { AssetSymbol } from '#/types/wallet'

/** QR code as crisp SVG modules. */
export const QrCode = ({
  value,
  label = 'QR code for the Fiber invoice',
}: {
  readonly value: string
  readonly label?: string
}) => {
  const { size, path } = useMemo(() => qrMatrix(value), [value])
  return (
    <svg
      className="h-auto w-full"
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={label}
    >
      <path d={path} fill="#0a0b0d" />
    </svg>
  )
}

type BrandedQrProps = {
  readonly value: string
  readonly asset: AssetSymbol
  readonly label?: string
}

/** Large white QR card with the token logo in the middle (`.qrw`). */
export const BrandedQr = ({ value, asset, label }: BrandedQrProps) => (
  <div className="relative mx-auto mt-5 mb-2.5 w-[min(236px,62vw)] rounded-[22px] bg-white p-3.5 shadow-[0_0_0_6px_var(--color-acs)]">
    <div>
      <QrCode value={value} label={label} />
    </div>
    <span className="absolute top-1/2 left-1/2 size-12 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white p-1">
      <AssetIcon asset={asset} className="size-full" />
    </span>
  </div>
)

/** Compact white QR card used in a transaction's details. */
export const SmallQr = ({ value }: { readonly value: string }) => (
  <div className="mx-auto mt-1 mb-2.5 w-[200px] rounded-[14px] bg-white p-2.5">
    <QrCode value={value} />
  </div>
)
