import { useId } from 'react'

type PilaMarkProps = {
  /** Size classes; defaults to 32px. */
  readonly className?: string
}

/** The gold Pila pillar mark. */
export const PilaMark = ({ className = 'size-8' }: PilaMarkProps) => {
  const gradientId = useId()
  return (
    <svg className={className} viewBox="26 18 92 102" aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f3da82" />
          <stop offset=".5" stopColor="#ddb35a" />
          <stop offset="1" stopColor="#c69942" />
        </linearGradient>
      </defs>
      <g fill={`url(#${gradientId})`}>
        <rect x="29" y="22" width="86" height="13" rx="1.5" />
        <rect x="40" y="42" width="64" height="13" rx="1.5" />
        <rect x="52" y="62" width="15" height="33" rx="1.5" />
        <rect x="77" y="62" width="15" height="33" rx="1.5" />
        <rect x="36" y="103" width="72" height="13" rx="1.5" />
      </g>
    </svg>
  )
}
