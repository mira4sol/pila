import { AssetGlyph } from '#/components/assets/asset-icon'
import { Icon } from '#/components/ui/icon'
import { cn } from '#/lib/cn'
import type { IconName } from '#/types/icon'
import type { AssetSymbol } from '#/types/wallet'
import type { CSSProperties, ReactNode } from 'react'
import { useId } from 'react'

/* Scene geometry, in the SVG's 480 × 420 viewBox. */
const W = 480
const H = 420
const HUB = { x: 240, y: 215 }

type Peer = {
  readonly x: number
  readonly y: number
  /** Control point of the channel's curve towards the hub. */
  readonly cx: number
  readonly cy: number
  /** Token sitting on this peer, if any. */
  readonly asset?: AssetSymbol
  /** Payments flowing into the wallet (green) or out of it (orange). */
  readonly incoming: boolean
  readonly delay: number
}

const PEERS: readonly Peer[] = [
  { x: 62, y: 78, cx: 150, cy: 110, asset: 'sUSD', incoming: true, delay: 0 },
  {
    x: 420,
    y: 64,
    cx: 360,
    cy: 140,
    asset: 'rUSD',
    incoming: false,
    delay: 0.5,
  },
  {
    x: 448,
    y: 262,
    cx: 340,
    cy: 230,
    asset: 'cWBTC',
    incoming: true,
    delay: 0.9,
  },
  { x: 372, y: 384, cx: 320, cy: 300, incoming: false, delay: 0.3 },
  { x: 96, y: 356, cx: 170, cy: 300, asset: 'CKB', incoming: true, delay: 0.7 },
  { x: 30, y: 214, cx: 130, cy: 190, incoming: false, delay: 1.1 },
]

/** Faint peer-to-peer channels that do not touch the wallet. */
const MESH = [
  'M62 78Q240 0 420 64',
  'M448 262Q450 340 372 384',
  'M96 356Q20 300 30 214',
] as const

const channelPath = (p: Peer): string =>
  `M${p.x} ${p.y}Q${p.cx} ${p.cy} ${HUB.x} ${HUB.y}`

/** Position of a scene point as a percentage of the box, for HTML overlays. */
const at = (x: number, y: number): CSSProperties => ({
  left: `${(x / W) * 100}%`,
  top: `${(y / H) * 100}%`,
})

const FloatingCard = ({
  icon,
  tone,
  title,
  caption,
  className,
  delay,
}: {
  readonly icon: IconName
  readonly tone: 'green' | 'accent'
  readonly title: ReactNode
  readonly caption: string
  readonly className: string
  readonly delay: string
}) => (
  <div
    className={cn('absolute z-2 animate-float', className)}
    style={{ animationDelay: delay }}
  >
    <div className="flex items-center gap-2.5 rounded-2xl border border-ln2 bg-[rgba(23,24,29,.86)] py-2.5 pr-4 pl-2.5 shadow-[0_18px_40px_rgba(0,0,0,.45)] backdrop-blur-md">
      <span
        className={cn(
          'grid size-9 flex-none place-items-center rounded-xl',
          tone === 'green' ? 'bg-gns text-gn' : 'bg-acs text-ac',
        )}
      >
        <Icon name={icon} className="size-[18px]" />
      </span>
      <span className="whitespace-nowrap">
        <b className="block text-[14px] leading-tight font-bold">{title}</b>
        <small className="block text-[12px] text-mu">{caption}</small>
      </span>
    </div>
  </div>
)

const Scene = () => {
  const id = useId()
  const ref = (name: string) => `${id}-${name}`
  const url = (name: string) => `url(#${ref(name)})`
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="absolute inset-0 size-full overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <pattern
          id={ref('dots')}
          width="24"
          height="24"
          patternUnits="userSpaceOnUse"
        >
          <circle cx="2" cy="2" r="1" fill="#2a2c33" />
        </pattern>
        <radialGradient id={ref('glow')}>
          <stop offset="0" stopColor="#f5973a" stopOpacity=".32" />
          <stop offset="1" stopColor="#f5973a" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={ref('shield')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2b2c34" />
          <stop offset="1" stopColor="#141519" />
        </linearGradient>
        <linearGradient id={ref('edge')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffb36b" />
          <stop offset=".55" stopColor="#f5973a" />
          <stop offset="1" stopColor="#a85a12" />
        </linearGradient>
        <linearGradient id={ref('card')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#23252c" />
          <stop offset="1" stopColor="#17181d" />
        </linearGradient>
        <linearGradient id={ref('gold')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f3da82" />
          <stop offset="1" stopColor="#c69942" />
        </linearGradient>
      </defs>

      <rect
        x="-40"
        y="-40"
        width={W + 80}
        height={H + 80}
        fill={url('dots')}
        opacity=".6"
      />
      <circle cx={HUB.x} cy={HUB.y} r="170" fill={url('glow')} />

      {/* Fiber network: peers and the payment channels between them. */}
      <g fill="none" strokeLinecap="round">
        {MESH.map((d) => (
          <path
            key={d}
            d={d}
            stroke="#23252c"
            strokeWidth="1.5"
            strokeDasharray="3 6"
          />
        ))}
        {PEERS.map((p) => (
          <g key={`${p.x}-${p.y}`}>
            <path d={channelPath(p)} stroke="#31333b" strokeWidth="1.5" />
            <path
              d={channelPath(p)}
              stroke={p.incoming ? '#3dd68c' : '#f5973a'}
              strokeWidth="2.5"
              strokeDasharray="5 35"
              className="animate-flow"
              style={{
                animationDelay: `${p.delay}s`,
                animationDirection: p.incoming ? 'reverse' : 'normal',
              }}
            />
          </g>
        ))}
      </g>
      {PEERS.filter((p) => !p.asset).map((p) => (
        <g key={`node-${p.x}`}>
          <circle
            cx={p.x}
            cy={p.y}
            r="10"
            fill="#17181d"
            stroke="#31333b"
            strokeWidth="1.5"
          />
          <circle
            cx={p.x}
            cy={p.y}
            r="3.5"
            fill={p.incoming ? '#3dd68c' : '#f5973a'}
            className="animate-blink"
            style={{ animationDelay: `${p.delay}s` }}
          />
        </g>
      ))}

      {/* Slow orbit: the wallet is always online. */}
      <g className="animate-orbit [transform-box:view-box] [transform-origin:240px_215px]">
        <circle
          cx={HUB.x}
          cy={HUB.y}
          r="128"
          fill="none"
          stroke="#f5973a"
          strokeOpacity=".28"
          strokeDasharray="2 10"
          strokeLinecap="round"
        />
        <circle cx={HUB.x + 128} cy={HUB.y} r="4" fill="#ffb36b" />
      </g>
      <circle
        cx={HUB.x}
        cy={HUB.y}
        r="96"
        fill="none"
        stroke="#23252c"
        strokeWidth="1.5"
      />

      {/* The custodial wallet: a card guarded by a shield. */}
      <g className="animate-float [animation-duration:5s]">
        <g transform="rotate(-12 240 215)">
          <rect
            x="146"
            y="150"
            width="188"
            height="116"
            rx="18"
            fill={url('card')}
            stroke="#31333b"
            strokeWidth="1.5"
          />
          <rect
            x="146"
            y="176"
            width="188"
            height="16"
            fill="#0a0b0d"
            opacity=".55"
          />
          <rect
            x="164"
            y="208"
            width="26"
            height="20"
            rx="5"
            fill={url('gold')}
          />
          <rect x="164" y="242" width="70" height="6" rx="3" fill="#31333b" />
          <rect x="290" y="240" width="28" height="10" rx="5" fill="#31333b" />
        </g>
        <path
          d="M240 138 302 161V221C302 262 275 291 240 306 205 291 178 262 178 221V161Z"
          fill={url('shield')}
          stroke={url('edge')}
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        <path
          d="M240 152 290 170V221C290 254 268 278 240 291 212 278 190 254 190 221V170Z"
          fill="none"
          stroke="#f5973a"
          strokeOpacity=".22"
        />
        <path
          d="M225 214V203A15 15 0 0 1 255 203V214"
          fill="none"
          stroke="#f5973a"
          strokeWidth="5"
          strokeLinecap="round"
        />
        <rect
          x="215"
          y="210"
          width="50"
          height="40"
          rx="10"
          fill={url('edge')}
        />
        <circle cx="240" cy="226" r="5.5" fill="#1a0f03" />
        <rect x="237.5" y="228" width="5" height="11" rx="2.5" fill="#1a0f03" />
        <circle
          cx="291"
          cy="286"
          r="16"
          fill="#3dd68c"
          stroke="#121317"
          strokeWidth="4"
        />
        <path
          d="M283.5 286.5 288.5 291.5 298.5 280.5"
          fill="none"
          stroke="#0a0b0d"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  )
}

/** Custodial wallet on the Fiber Network: the visual half of the auth screen. */
export const AuthIllustration = ({
  className,
}: {
  readonly className?: string
}) => (
  <aside
    aria-hidden="true"
    className={cn(
      'relative flex-col overflow-hidden rounded-[24px] border border-ln bg-[radial-gradient(110%_75%_at_75%_15%,rgba(245,151,58,.20),transparent_55%),radial-gradient(80%_60%_at_0%_100%,rgba(61,214,140,.09),transparent_60%),linear-gradient(160deg,#17181d,#0d0e11)]',
      className,
    )}
  >
    <div className="relative flex flex-1 items-center justify-center px-8">
      <div className="relative aspect-[480/420] w-full max-w-[520px]">
        <Scene />
        {PEERS.filter((p) => p.asset).map((p) => (
          <span
            key={p.asset}
            className="absolute z-1 -translate-x-1/2 -translate-y-1/2"
            style={at(p.x, p.y)}
          >
            <span
              className="block size-10 animate-float rounded-full shadow-[0_0_0_5px_#121317,0_10px_24px_rgba(0,0,0,.5)]"
              style={{ animationDelay: `${p.delay}s` }}
            >
              {p.asset ? <AssetGlyph asset={p.asset} /> : null}
            </span>
          </span>
        ))}
        <FloatingCard
          icon="down"
          tone="green"
          title="+120.00 sUSD"
          caption="Received · settled in 0.3s"
          className="top-[3%] left-[24%]"
          delay=".4s"
        />
        <FloatingCard
          icon="bolt"
          tone="accent"
          title="Fiber channel"
          caption="Instant, low-fee payments"
          className="top-[55%] left-0"
          delay="1.2s"
        />
        <FloatingCard
          icon="lock"
          tone="green"
          title="Keys kept safe"
          caption="Pila holds them for you"
          className="top-[74%] right-0"
          delay=".8s"
        />
      </div>
    </div>

    <div className="px-8 pb-8">
      <h2 className="text-[26px] leading-[1.2] tracking-[-.025em]">
        Your money, moving at Fiber speed.
      </h2>
      <p className="mt-2 max-w-[440px] text-[15px] leading-normal text-mu">
        Pila looks after your keys in a secure custodial wallet, so you can
        send, receive and cash out instantly.
      </p>
    </div>
  </aside>
)
