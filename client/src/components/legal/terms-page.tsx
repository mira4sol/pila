import { LegalPage } from '#/components/legal/legal-page'
import type { LegalSection } from '#/components/legal/legal-page'

const TERMS_SECTIONS: readonly LegalSection[] = [
  {
    title: 'About Pila',
    paragraphs: [
      'Pila (pila.cash) is a custodial wallet built on Nervos CKB and the Fiber Network. You can hold, send, and receive CKB, sUSD, rUSD, and cWBTC, pay nearby devices offline over NFC or Bluetooth in our mobile app, and withdraw to supported bank accounts.',
      'By creating an account or using Pila on web, Android, or iOS, you agree to these terms.',
    ],
  },
  {
    title: 'Testnet only',
    paragraphs: [
      'Pila is currently running on testnet. All balances, deposits, faucet claims, and transfers use test tokens with no real monetary value. Bank withdrawals on testnet are simulated and do not move real money.',
      'Because this is a test environment, we may reset testnet balances, adjust faucet limits, or change features at any time without notice.',
    ],
  },
  {
    title: 'Your account',
    paragraphs: [
      'You sign in to Pila with your email address and a one-time verification code. You are responsible for keeping your email account secure, because anyone who can read your sign-in codes can access your Pila wallet.',
      'You must be at least 18 years old and legally able to use payment services in your country to open an account.',
    ],
  },
  {
    title: 'Custody of tokens',
    paragraphs: [
      'Pila is a custodial wallet. We hold tokens on your behalf and manage the Fiber node, payment channels, liquidity, and private keys for you. Your wallet balance reflects what Pila owes you on our internal ledger.',
    ],
  },
  {
    title: 'Fees',
    bullets: [
      {
        label: 'Pila to Pila transfers',
        text: 'Free and instant.',
      },
      {
        label: 'External Fiber and CKB sends',
        text: 'Standard network fees apply. We show the fee or maximum fee before you confirm.',
      },
      {
        label: 'Bank withdrawals',
        text: 'Flat 0.9% fee on the withdrawal amount (simulated on testnet).',
      },
    ],
  },
  {
    title: 'Offline payments (Nearby Pay)',
    paragraphs: [
      'In the Pila mobile app for Android and iOS, you can pay another nearby user over NFC or Bluetooth without an internet connection. Your phone signs the payment with a key stored on your device, and the transfer settles once the receiver relays it online.',
      'Only authorize offline payments when you have enough balance to cover them. Offline authorizations cannot be reversed once settled.',
    ],
  },
  {
    title: 'Bank withdrawals and identity checks',
    paragraphs: [
      'Crypto deposits, sends, and testnet faucet claims do not require identity verification. Before using bank withdrawals (NGN or USD), you must complete an identity check handled by our verification partner, Dojah.',
      'You are responsible for checking that the bank account details you enter are accurate. Once a payout is sent, it usually cannot be cancelled.',
    ],
  },
  {
    title: 'What is not allowed',
    paragraphs: [
      'Do not use Pila for illegal activity, fraud, money laundering, spam, abuse of the testnet faucet, or attempts to break or disrupt our servers. We may restrict or suspend accounts that break these rules or create a security risk.',
    ],
  },
  {
    title: 'Service availability and limits on liability',
    paragraphs: [
      'Pila is provided as is. We work to keep the app and wallet running smoothly, but we cannot promise uninterrupted uptime or that external networks (such as Nervos CKB, Fiber peers, or banking rails) will always be available.',
      'To the extent allowed by law, Pila is not responsible for indirect losses, loss of test tokens, or delays caused by third-party networks or incorrect payment details you enter.',
    ],
  },
  {
    title: 'Changes and contact',
    paragraphs: [
      'We may update these terms as Pila changes. If you keep using Pila after an update, you agree to the revised terms. If you have questions, email us at team@pila.cash.',
    ],
  },
]

export const TermsPage = () => (
  <LegalPage
    active="terms"
    title="Terms and Conditions"
    subtitle="Plain rules for using Pila on web, Android, and iOS."
    updated="December 2026"
    sections={TERMS_SECTIONS}
  />
)
