import { LegalPage } from '#/components/legal/legal-page'
import type { LegalSection } from '#/components/legal/legal-page'

const PRIVACY_SECTIONS: readonly LegalSection[] = [
  {
    title: 'What this policy covers',
    paragraphs: [
      'This Privacy Policy explains what data Pila (pila.cash) collects when you use our website, web app, or mobile apps, how we use it, and who we share it with. We only collect what we need to run your wallet and process payments.',
    ],
  },
  {
    title: 'Information we collect',
    bullets: [
      {
        label: 'Account info',
        text: 'Your email address (used to send login codes and transaction receipts), country, and display currency preference.',
      },
      {
        label: 'Wallet and transaction records',
        text: 'Your balances, deposits, Fiber invoices, payment links, transfers, testnet faucet claims, and bank withdrawal records.',
      },
      {
        label: 'Saved bank recipients',
        text: 'If you save a bank account for withdrawals, we store the recipient nickname, account holder name, bank name, account number, bank or routing code, and (for US wire transfers) beneficiary address and email.',
      },
      {
        label: 'Identity verification (KYC)',
        text: 'If you verify your identity for bank withdrawals, our verification partner Dojah collects your verification details directly. Pila only receives and stores your verification status, reference ID, and summary result. We do not store copies of your ID documents.',
      },
      {
        label: 'Nearby Pay device keys',
        text: 'When you enable offline payments on your phone, the app creates a signing key on your device and sends only the public key and a short device label to Pila. Your private key stays on your device.',
      },
      {
        label: 'Basic technical data',
        text: 'Your IP address (used for rate limiting and stopping abuse) and a session token stored in your browser or app so you stay logged in.',
      },
    ],
  },
  {
    title: 'How we use your data',
    bullets: [
      {
        text: 'Send one-time login codes and keep your wallet session active.',
      },
      {
        text: 'Process deposits, transfers, offline payments, faucet claims, and bank payouts.',
      },
      {
        text: 'Send essential account notifications, such as completed withdrawal emails.',
      },
      {
        text: 'Detect abuse, stop unauthorized access, and meet payment compliance checks.',
      },
    ],
  },
  {
    title: 'Services we share data with',
    paragraphs: [
      'We do not sell your personal information. We only pass the minimum data needed to the services that power Pila:',
    ],
    bullets: [
      {
        label: 'Resend',
        text: 'Delivers sign-in codes and payout receipt emails to your email address.',
      },
      {
        label: 'Dojah',
        text: 'Runs identity verification when you choose to unlock bank withdrawals.',
      },
      {
        label: 'Anchor',
        text: 'Verifies bank accounts and processes NGN and USD bank payouts (sandbox on testnet).',
      },
      {
        label: 'Nervos CKB and Fiber Network',
        text: 'Settles external on-chain and payment-channel transactions. Public blockchain transactions are visible on chain.',
      },
      {
        label: 'CoinGecko',
        text: 'Provides public token prices. We do not send any personal user data to CoinGecko.',
      },
    ],
  },
  {
    title: 'Cookies and local storage',
    paragraphs: [
      'Pila uses one essential cookie (pila_token) to keep you signed in on the web, and local storage on your device to cache display settings, recent balances, and offline payment keys. We do not use advertising trackers or third-party marketing cookies.',
    ],
  },
  {
    title: 'How long we keep your data',
    paragraphs: [
      'We keep your account and wallet data for as long as your account is open. If you ask to close your account, we delete personal data that we no longer need, though we may keep ledger and verification records where required for security, fraud prevention, or legal obligations.',
    ],
  },
  {
    title: 'Your rights',
    paragraphs: [
      'You can ask us what personal data we have on file, ask us to fix wrong details, or ask to delete your account by emailing team@pila.cash. Please note that confirmed blockchain transactions are public and cannot be altered or deleted.',
    ],
  },
  {
    title: 'Changes and contact',
    paragraphs: [
      'If we update this Privacy Policy, we will change the date at the top of this page. For any privacy questions or data requests, email team@pila.cash.',
    ],
  },
]

export const PrivacyPage = () => (
  <LegalPage
    active="privacy"
    title="Privacy Policy"
    subtitle="What data Pila collects, why we need it, and who we share it with."
    updated="December 2026"
    sections={PRIVACY_SECTIONS}
  />
)
