import {
  block,
  BRAND,
  COLORS,
  divider,
  heading,
  MONO,
  paragraph,
  renderLayout,
  type RenderedEmail,
} from './layout.js';

export type { RenderedEmail } from './layout.js';

export interface OtpEmailInput {
  code: string;
  ttlMinutes: number;
}

const minutesLabel = (minutes: number): string => `${minutes} minute${minutes === 1 ? '' : 's'}`;

export const renderOtpEmail = ({ code, ttlMinutes }: OtpEmailInput): RenderedEmail => {
  const expiry = minutesLabel(ttlMinutes);
  const subject = `${code} is your ${BRAND} sign-in code`;
  const preheader = `Your ${BRAND} code expires in ${expiry}. Never share it with anyone.`;

  const text = [
    `Your ${BRAND} sign-in code`,
    '',
    code,
    '',
    `This code expires in ${expiry} and can only be used once.`,
    `${BRAND} will never ask you for this code by phone, chat or email.`,
    '',
    "Didn't request this? You can safely ignore this email; no one can sign in without the code.",
    '',
    `- The ${BRAND} team`,
  ].join('\n');

  const body = [
    heading('Your sign-in code'),
    paragraph(`Enter this code in the ${BRAND} app to continue.`, { muted: true, pad: '0 0 24px 0' }),
    block(
      `background-color:${COLORS.accentSoft};border-radius:12px;padding:20px 12px;text-align:center;`,
      `<span style="font-family:${MONO};font-size:36px;line-height:44px;font-weight:700;letter-spacing:10px;color:${COLORS.accent};">${code}</span>`,
    ),
    paragraph(
      `This code expires in <strong>${expiry}</strong> and can only be used once. ${BRAND} will never ask you for it by phone, chat or email.`,
      { size: 14, pad: '24px 0 16px 0' },
    ),
    divider(),
    paragraph(
      "Didn't request this? You can safely ignore this email. No one can sign in to your account without the code.",
      { muted: true, size: 13, pad: '0' },
    ),
  ].join('\n');

  return {
    subject,
    html: renderLayout({
      subject,
      preheader,
      body,
      footerNote: `You received this email because a sign-in was requested for your ${BRAND} account.`,
    }),
    text,
  };
};
