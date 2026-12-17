import {
  ArrowDownLeft,
  ArrowUpRight,
  BatteryFull,
  Check,
  Link2,
  Signal,
  WifiOff,
} from 'lucide-react'
import { LANDING_LOGO_SRC, PHONE_EXAMPLES } from './landing-content'

const PHONE_ACTIONS = [
  { Icon: ArrowUpRight, title: 'Send' },
  { Icon: ArrowDownLeft, title: 'Receive' },
  { Icon: Link2, title: 'Request' },
] as const

/** Index of the step whose phone screen shows the device offline. */
const OFFLINE_STEP = 2

type LandingPhoneProps = {
  readonly step: number
}

export const LandingPhone = ({ step }: LandingPhoneProps) => {
  const example = PHONE_EXAMPLES[step] ?? PHONE_EXAMPLES[0]
  const { Icon, label, amount, note } = example
  return (
    <div className="phone" aria-hidden="true">
      <div className="flex items-center justify-between text-xs font-semibold">
        9:41{' '}
        <div className="flex items-center gap-1">
          {step === OFFLINE_STEP ? <WifiOff size={15} /> : <Signal size={15} />}
          <BatteryFull size={18} />
        </div>
      </div>
      <div className="flex items-center justify-between pt-7">
        <b className="flex items-center gap-2 text-xl tracking-tighter">
          <img src={LANDING_LOGO_SRC} width="18" alt="" />
          Pila
        </b>
        {/* Tailwind's orange-300: the app theme drops the default palette. */}
        <span className="text-xs text-[oklch(83.7%_0.128_66.29)]">Testnet</span>
      </div>
      <div className="screen text-center" key={step}>
        <span className="success-icon">
          <Icon size={32} strokeWidth={1.6} />
        </span>
        <p>{label}</p>
        <strong>
          {amount} <em>sUSD</em>
        </strong>
        <small className="flex items-center justify-center gap-2">
          {step !== 0 && <Check size={14} />}
          {note}
        </small>
      </div>
      <div className="flex justify-around">
        {PHONE_ACTIONS.map(({ Icon: Action, title }) => (
          <div key={title} className="flex flex-col items-center gap-2 text-xs">
            <span className="circle">
              <Action size={18} />
            </span>
            {title}
          </div>
        ))}
      </div>
    </div>
  )
}
