import { getAsset, type AssetSymbol } from '../config/assets.js';
import type { PayoutRailType } from '../db/schema.js';
import { formatMinorUnits } from '../utils/money.js';
import { formatAmount, formatDateTime } from './format.js';
import {
  amountHero,
  badge,
  BRAND,
  detailsTable,
  detailsText,
  divider,
  escapeHtml,
  heading,
  paragraph,
  renderLayout,
  type DetailRow,
  type RenderedEmail,
} from './layout.js';

export interface OfframpCompletedEmailInput {
  asset: AssetSymbol;
  /** Crypto sold, base units. */
  amount: bigint;
  fiatCurrency: 'NGN' | 'USD';
  /** Kobo or cents. */
  fiatAmount: bigint;
  usdValueCents: bigint;
  /** "1375.75", or null when no NGN rate applied. */
  usdNgnRate: string | null;
  rail: PayoutRailType;
  accountName: string;
  accountNumber: string;
  bankName: string;
  newBalance: bigint;
  reference: string;
  completedAt: Date;
}

const CURRENCY_SYMBOL = { NGN: '₦', USD: '$' } as const;

const RAIL_LABEL: Record<PayoutRailType, string> = {
  nip: 'Bank transfer (NIP)',
  ach: 'ACH transfer',
  wire: 'Domestic wire',
};

/** 137574n -> "1,375.74" */
const groupedMinor = (minor: bigint): string => {
  const [whole = '0', fraction = '00'] = formatMinorUnits(minor).split('.');
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${fraction}`;
};

/** Only the last four digits: the email may be read on a shared device. */
const maskAccount = (accountNumber: string): string => `•••• ${accountNumber.slice(-4)}`;

export const renderOfframpCompletedEmail = (input: OfframpCompletedEmailInput): RenderedEmail => {
  const symbol = CURRENCY_SYMBOL[input.fiatCurrency];
  const fiat = `${symbol}${groupedMinor(input.fiatAmount)}`;
  const sold = `${formatAmount(input.amount, input.asset)} ${input.asset}`;
  const subject = `Withdrawal successful: ${fiat} sent to ${input.bankName}`;
  const preheader = `${fiat} was paid to ${input.accountName} (${maskAccount(input.accountNumber)}).`;

  const rows: DetailRow[] = [
    { label: 'Paid to', value: input.accountName },
    { label: 'Bank', value: input.bankName },
    { label: 'Account', value: maskAccount(input.accountNumber), mono: true },
    { label: 'Method', value: RAIL_LABEL[input.rail] },
    { label: 'You sold', value: `${sold} (${getAsset(input.asset).name})` },
    { label: 'Value', value: `$${groupedMinor(input.usdValueCents)}` },
    ...(input.usdNgnRate ? [{ label: 'Rate', value: `$1 = ₦${input.usdNgnRate}` }] : []),
    { label: 'Date', value: formatDateTime(input.completedAt) },
    { label: 'Reference', value: input.reference, mono: true },
    {
      label: `New ${input.asset} balance`,
      value: `${formatAmount(input.newBalance, input.asset)} ${input.asset}`,
      emphasis: true,
    },
  ];

  const body = [
    heading('Withdrawal successful'),
    // paragraph() takes HTML, so the bank-supplied name is escaped here.
    paragraph(`Your cash out was paid into ${escapeHtml(input.accountName)}'s account.`, {
      muted: true,
      pad: '0 0 20px 0',
    }),
    amountHero({
      label: 'Amount sent',
      amount: fiat,
      unit: input.fiatCurrency,
      tone: 'success',
      note: `You sold ${sold}`,
    }),
    detailsTable(rows),
    divider(),
    paragraph(
      `<strong>Didn't make this withdrawal?</strong> Sign in to ${BRAND}, check your recent activity and contact support right away.`,
      { size: 13, pad: '0 0 8px 0' },
    ),
    paragraph('Bank transfers can take a little while to show in the receiving account.', {
      muted: true,
      size: 13,
      pad: '0',
    }),
  ].join('\n');

  const text = [
    'Withdrawal successful',
    '',
    `${fiat} was paid to ${input.accountName} (${maskAccount(input.accountNumber)}).`,
    '',
    detailsText(rows),
    '',
    `Didn't make this withdrawal? Sign in to ${BRAND}, check your recent activity and contact support right away.`,
    '',
    `- The ${BRAND} team`,
  ].join('\n');

  return {
    subject,
    html: renderLayout({
      subject,
      preheader,
      eyebrow: badge('Paid'),
      body,
      footerNote: `You received this email because a withdrawal was made from your ${BRAND} account.`,
    }),
    text,
  };
};
