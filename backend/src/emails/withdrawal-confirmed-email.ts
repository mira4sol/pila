import { getAsset, type AssetSymbol } from '../config/assets.js';
import { formatAmount, formatDateTime, shorten } from './format.js';
import {
  amountHero,
  badge,
  BRAND,
  detailsTable,
  detailsText,
  divider,
  heading,
  paragraph,
  renderLayout,
  type DetailRow,
  type RenderedEmail,
} from './layout.js';

export interface WithdrawalConfirmedEmailInput {
  asset: AssetSymbol;
  amount: bigint;
  fee: bigint;
  newBalance: bigint;
  transferId: string;
  /** The invoice or keysend pubkey the funds went to. */
  destination: string;
  paymentHash: string | null;
  confirmedAt: Date;
  network: string;
}

export const renderWithdrawalConfirmedEmail = (input: WithdrawalConfirmedEmailInput): RenderedEmail => {
  const { asset } = input;
  const amount = formatAmount(input.amount, asset);
  const withUnit = (value: bigint): string => `${formatAmount(value, asset)} ${asset}`;
  const subject = `You sent ${amount} ${asset}`;
  const preheader = `Your withdrawal of ${amount} ${asset} was delivered. New balance: ${withUnit(input.newBalance)}.`;

  const rows: DetailRow[] = [
    { label: 'Sent', value: withUnit(input.amount) },
    { label: 'Network fee', value: withUnit(input.fee) },
    { label: 'Total deducted', value: withUnit(input.amount + input.fee), emphasis: true },
    { label: 'To', value: shorten(input.destination, 12, 6), mono: true },
    { label: 'Asset', value: `${getAsset(asset).name} (${asset})` },
    { label: 'Network', value: input.network },
    { label: 'Date', value: formatDateTime(input.confirmedAt) },
    { label: 'Reference', value: shorten(input.transferId, 8, 4), mono: true },
    ...(input.paymentHash ? [{ label: 'Payment hash', value: shorten(input.paymentHash), mono: true }] : []),
    { label: 'New balance', value: withUnit(input.newBalance), emphasis: true },
  ];

  const body = [
    heading('Withdrawal sent'),
    paragraph('Your payment was delivered to the recipient.', { muted: true, pad: '0 0 20px 0' }),
    amountHero({
      label: 'Amount sent',
      amount: `−${amount}`,
      unit: asset,
      tone: 'ink',
      note: `Network fee ${withUnit(input.fee)}`,
    }),
    detailsTable(rows),
    divider(),
    paragraph(
      `<strong>Didn't make this withdrawal?</strong> Sign in to ${BRAND}, check your recent activity and contact support right away.`,
      { size: 13, pad: '0 0 8px 0' },
    ),
    paragraph('Fiber payments are final once delivered and cannot be reversed.', {
      muted: true,
      size: 13,
      pad: '0',
    }),
  ].join('\n');

  const text = [
    'Withdrawal sent',
    '',
    `${amount} ${asset} was delivered to the recipient.`,
    '',
    detailsText(rows),
    '',
    `Didn't make this withdrawal? Sign in to ${BRAND}, check your recent activity and contact support right away.`,
    'Fiber payments are final once delivered and cannot be reversed.',
    '',
    `- The ${BRAND} team`,
  ].join('\n');

  return {
    subject,
    html: renderLayout({
      subject,
      preheader,
      eyebrow: badge('Confirmed'),
      body,
      footerNote: `You received this email because a withdrawal was made from your ${BRAND} account.`,
    }),
    text,
  };
};
