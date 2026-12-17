import {
  ArrowUpRight,
  Landmark,
  Nfc,
  Repeat2,
  Wallet,
  WifiOff,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export const LANDING_NAVIGATION = [
  ['Overview', '#overview'],
  ['How it works', '#how-it-works'],
  ['Fees', '#fees'],
  ['FAQ', '#faq'],
] as const

type LandingQuestion = {
  readonly question: string
  readonly answer: string
  /** Optional link appended to the answer after a comma. */
  readonly link?: { readonly label: string; readonly href: string }
}

export const ANDROID_TEST_APK_URL =
  'https://fs.micro1.dev/public/share/5oNwt8hKg4loFkMuwTfpwg'

export const LANDING_QUESTIONS: ReadonlyArray<LandingQuestion> = [
  {
    question: 'Can I use real money?',
    answer:
      'Not yet. Pila is on testnet. All four supported assets (CKB, sUSD, rUSD and cWBTC) are test tokens. Payments and withdrawals don’t move real funds.',
  },
  {
    question: 'Who holds my tokens?',
    answer:
      'Pila is custodial. Pila holds tokens on your behalf and manages the Fiber node, payment channels, liquidity, keys and backups. You access your wallet through an account.',
  },
  {
    question: 'What do I need to pay offline?',
    answer:
      'For an in-person payment, both devices need the Pila app for Android or iOS, since web browsers can’t use NFC or Bluetooth. The devices must be nearby and share a common connection, either NFC or Bluetooth. You don’t need an internet connection for the handoff',
    link: { label: 'download the APK for testing', href: ANDROID_TEST_APK_URL },
  },
  {
    question: 'How much does it cost?',
    answer:
      'Transfers between Pila users are instant and free. The withdrawal flow uses a flat 0.9% fee to go directly to a local bank account. On testnet, these transactions are simulated.',
  },
]

type LandingStep = {
  readonly title: string
  readonly detail: string
  readonly Icon: LucideIcon
}

export const LANDING_STEPS: ReadonlyArray<LandingStep> = [
  {
    title: 'Hold on any device',
    detail:
      'Deposit CKB, sUSD, rUSD or cWBTC in one custodial account. Pila manages the channels, keys and backups for you.',
    Icon: Wallet,
  },
  {
    title: 'Send or request instantly',
    detail:
      'Send tokens to another Pila user instantly and for free. To request a payment, just share a link.',
    Icon: Repeat2,
  },
  {
    title: 'Pay without internet',
    detail:
      'No signal at checkout? Pay a nearby device over NFC or Bluetooth, even when you’re offline.',
    Icon: WifiOff,
  },
  {
    title: 'Withdraw to your bank',
    detail:
      'Go straight from your wallet to a local bank account for a flat 0.9% fee. Try it with simulated funds on testnet.',
    Icon: Landmark,
  },
]

type PhoneExample = {
  readonly Icon: LucideIcon
  readonly label: string
  readonly amount: string
  readonly note: string
}

/** What the phone mockup shows for each step, index-aligned with LANDING_STEPS. */
export const PHONE_EXAMPLES: ReadonlyArray<PhoneExample> = [
  {
    Icon: Wallet,
    label: 'Wallet balance',
    amount: '250.00',
    note: 'Test tokens',
  },
  {
    Icon: ArrowUpRight,
    label: 'Sent to Alex',
    amount: '15.00',
    note: 'Transfer fee: 0.00',
  },
  { Icon: Nfc, label: 'Offline payment', amount: '8.50', note: 'Paid via NFC' },
  {
    Icon: Landmark,
    label: 'Bank withdrawal',
    amount: '99.10',
    note: 'After a 0.90 sUSD fee',
  },
]

export const LANDING_LOGO_SRC = '/landing/pila.png'
