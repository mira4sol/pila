import type { ReactNode } from 'react'
import { cn } from '#/lib/cn'
import type { AssetSymbol } from '#/types/wallet'

const Dollar = () => (
  <path
    d="M16 7.2v17.6M20.2 11.4c-.6-1.5-2.2-2.4-4.2-2.4-2.5 0-4.1 1.3-4.1 3.2 0 4.5 8.5 2.5 8.5 7.1 0 2-1.8 3.4-4.4 3.4-2.2 0-3.9-1-4.5-2.7"
    fill="none"
    stroke="#fff"
    strokeWidth="2.3"
    strokeLinecap="round"
  />
)

const GLYPHS: Record<AssetSymbol, ReactNode> = {
  sUSD: (
    <>
      <circle cx="16" cy="16" r="16" fill="#2775ca" />
      <Dollar />
    </>
  ),
  rUSD: (
    <>
      <circle cx="16" cy="16" r="16" fill="#0f9e78" />
      <circle
        cx="16"
        cy="16"
        r="12.2"
        fill="none"
        stroke="#fff"
        strokeOpacity=".35"
        strokeWidth="1.2"
      />
      <Dollar />
    </>
  ),
  cWBTC: (
    <>
      <circle cx="16" cy="16" r="16" fill="#f7931a" />
      <g
        transform="rotate(14 16 16)"
        fill="none"
        stroke="#fff"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12.6 9.6h5a2.9 2.9 0 0 1 0 5.8h-5zM12.6 15.4h5.8a3.1 3.1 0 0 1 0 6.2h-5.8zM12.6 9.6v12M10.8 9.6h1.8M10.8 21.6h1.8M14.2 7.6v2M17 7.6v2M14.2 21.6v2M17 21.6v2" />
      </g>
    </>
  ),
  CKB: (
    <>
      <circle cx="16" cy="16" r="15.5" fill="#0d0e10" stroke="#2c2e33" />
      <path d="M9.4 9.6h4.5l8.7 12.8h-4.5z" fill="#3cc68a" />
      <path d="M9.4 15.2l4 7.2h-4z" fill="#fff" />
      <path d="M22.6 9.6v7.2l-4-7.2z" fill="#fff" />
    </>
  ),
}

/** The bare token glyph, filling its container. */
export const AssetGlyph = ({ asset }: { readonly asset: AssetSymbol }) => (
  <svg className="size-full" viewBox="0 0 32 32" aria-hidden="true">
    {GLYPHS[asset]}
  </svg>
)

type AssetIconProps = {
  readonly asset: AssetSymbol
  /** Size classes; defaults to 40px. */
  readonly className?: string
  /** Overlay such as a direction badge. */
  readonly children?: ReactNode
}

/** Token icon in a positioned box (`.aic`). */
export const AssetIcon = ({
  asset,
  className = 'size-10',
  children,
}: AssetIconProps) => (
  <span className={cn('relative block flex-none', className)}>
    <AssetGlyph asset={asset} />
    {children}
  </span>
)
