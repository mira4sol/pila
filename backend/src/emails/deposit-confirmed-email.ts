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

export interface DepositConfirmedEmailInput {
  asset: AssetSymbol;
  amount: bigint;
  newBalance: bigint;
  depositId: string;
  paymentHash: string;
  confirmedAt: Date;
  network: string;
}

export const renderDepositConfirmedEmail = (input: DepositConfirmedEmailInput): RenderedEmail => {
  const { asset } = input;
  const amount = formatAmount(input.amount, asset);
  const balance = `${formatAmount(input.newBalance, asset)} ${asset}`;
  const subject = `You received ${amount} ${asset}`;
  const preheader = `Your deposit of ${amount} ${asset} is confirmed. New balance: ${balance}.`;

  const rows: DetailRow[] = [
    { label: 'Asset', value: `${getAsset(asset).name} (${asset})` },
    { label: 'Network', value: input.network },
    { label: 'Date', value: formatDateTime(input.confirmedAt) },
    { label: 'Reference', value: shorten(input.depositId, 8, 4), mono: true },
    { label: 'Payment hash', value: shorten(input.paymentHash), mono: true },
    { label: 'New balance', value: balance, emphasis: true },
  ];

  const body = [
    heading('Deposit received'),
    paragraph(`The funds are in your ${BRAND} wallet and ready to use.`, { muted: true, pad: '0 0 20px 0' }),
    amountHero({ label: 'Amount received', amount: `+${amount}`, unit: asset, tone: 'success' }),
    detailsTable(rows),
    divider(),
    paragraph(
      `Deposits are final once confirmed. Keep the reference above if you ever need help with this payment.`,
      { muted: true, size: 13, pad: '0' },
    ),
  ].join('\n');

  const text = [
    'Deposit received',
    '',
    `+${amount} ${asset} is now in your ${BRAND} wallet.`,
    '',
    detailsText(rows),
    '',
    'Keep the reference above if you ever need help with this payment.',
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
      footerNote: `You received this email because a deposit was made to your ${BRAND} account.`,
    }),
    text,
  };
};
