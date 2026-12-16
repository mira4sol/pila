/**
 * Shared building blocks for transactional emails. Table-based markup with inline styles,
 * because that is what Gmail, Outlook and Apple Mail render consistently.
 */

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export const BRAND = 'Pila';

export const COLORS = {
  background: '#f4f1ec',
  card: '#ffffff',
  ink: '#1c1b22',
  muted: '#6b6878',
  accent: '#3d2c8d',
  accentSoft: '#efebfb',
  border: '#e7e3dc',
  success: '#17714a',
  successSoft: '#e5f4ec',
  panel: '#faf8f5',
} as const;

export const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
export const MONO = "'SFMono-Regular', Menlo, Consolas, 'Liberation Mono', 'Courier New', monospace";

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch] ?? ch);

/** A single-cell table row; every block below is one of these so they stack inside the card. */
export const block = (style: string, content: string): string =>
  `<tr><td style="${style}">${content}</td></tr>`;

export const heading = (text: string): string =>
  block(
    `font-family:${FONT};font-size:20px;line-height:28px;font-weight:600;color:${COLORS.ink};padding-bottom:8px;`,
    escapeHtml(text),
  );

export const paragraph = (
  html: string,
  options: { muted?: boolean; size?: number; pad?: string } = {},
): string =>
  block(
    `font-family:${FONT};font-size:${options.size ?? 15}px;line-height:1.5;color:${
      options.muted ? COLORS.muted : COLORS.ink
    };padding:${options.pad ?? '0 0 16px 0'};`,
    html,
  );

export const divider = (): string =>
  block(
    'padding:8px 0 16px 0;',
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:1px solid ${COLORS.border};font-size:0;line-height:0;">&nbsp;</td></tr></table>`,
  );

/** Small rounded label such as "Confirmed". */
export const badge = (label: string, tone: 'success' | 'accent' = 'success'): string => {
  const [fg, bg] =
    tone === 'success' ? [COLORS.success, COLORS.successSoft] : [COLORS.accent, COLORS.accentSoft];
  return `<span style="display:inline-block;font-family:${FONT};font-size:12px;line-height:16px;font-weight:600;letter-spacing:0.3px;color:${fg};background-color:${bg};border-radius:999px;padding:4px 10px;">${escapeHtml(label)}</span>`;
};

/** The large centred figure at the top of a receipt, e.g. "+2.00 SUSD". */
export const amountHero = (input: {
  label: string;
  amount: string;
  unit: string;
  tone: 'success' | 'ink';
  note?: string;
}): string => {
  const color = input.tone === 'success' ? COLORS.success : COLORS.ink;
  const note = input.note
    ? `<div style="font-family:${FONT};font-size:13px;line-height:20px;color:${COLORS.muted};padding-top:6px;">${escapeHtml(input.note)}</div>`
    : '';
  return block(
    `background-color:${COLORS.panel};border:1px solid ${COLORS.border};border-radius:12px;padding:24px 16px;text-align:center;`,
    `<div style="font-family:${FONT};font-size:12px;line-height:16px;font-weight:600;letter-spacing:0.8px;text-transform:uppercase;color:${COLORS.muted};padding-bottom:8px;">${escapeHtml(input.label)}</div>
     <div style="font-family:${FONT};font-size:34px;line-height:40px;font-weight:700;letter-spacing:-0.5px;color:${color};">${escapeHtml(input.amount)}<span style="font-size:18px;font-weight:600;letter-spacing:0;color:${COLORS.muted};">&nbsp;${escapeHtml(input.unit)}</span></div>${note}`,
  );
};

export interface DetailRow {
  label: string;
  value: string;
  /** Monospace for ids, hashes and invoices. */
  mono?: boolean;
  /** Bold, with a rule above it: for totals. */
  emphasis?: boolean;
}

export const detailsTable = (rows: DetailRow[]): string => {
  const cells = rows
    .map(({ label, value, mono, emphasis }) => {
      const rule = emphasis ? `border-top:1px solid ${COLORS.border};` : '';
      const pad = emphasis ? 'padding:12px 0 6px 0;' : 'padding:6px 0;';
      const valueFont = mono ? `font-family:${MONO};font-size:13px;` : `font-family:${FONT};font-size:14px;`;
      return `<tr>
        <td style="${rule}${pad}font-family:${FONT};font-size:14px;line-height:20px;color:${COLORS.muted};vertical-align:top;">${escapeHtml(label)}</td>
        <td align="right" style="${rule}${pad}${valueFont}line-height:20px;color:${COLORS.ink};font-weight:${emphasis ? 700 : 500};text-align:right;word-break:break-all;">${escapeHtml(value)}</td>
      </tr>`;
    })
    .join('');
  return block(
    'padding:20px 0 8px 0;',
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${cells}</table>`,
  );
};

/** Plain-text twin of detailsTable for the text/plain part. */
export const detailsText = (rows: DetailRow[]): string => {
  const width = Math.max(...rows.map((r) => r.label.length)) + 2;
  return rows.map((r) => `${`${r.label}:`.padEnd(width)}${r.value}`).join('\n');
};

export interface LayoutInput {
  subject: string;
  /** Inbox preview line; hidden in the body. */
  preheader: string;
  /** Rows built with the helpers above. */
  body: string;
  /** Why the recipient got this email. */
  footerNote: string;
  /** Optional element shown above the card body, e.g. a badge. */
  eyebrow?: string;
}

export const renderLayout = ({
  subject,
  preheader,
  body,
  footerNote,
  eyebrow,
}: LayoutInput): string => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:${COLORS.background};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${COLORS.background};">
  <tr>
    <td align="center" style="padding:32px 16px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;">
        <tr>
          <td style="padding:0 8px 20px 8px;font-family:${FONT};font-size:22px;font-weight:700;letter-spacing:-0.3px;color:${COLORS.accent};">
            ${BRAND}
          </td>
        </tr>
        <tr>
          <td style="background-color:${COLORS.card};border:1px solid ${COLORS.border};border-radius:16px;padding:32px 28px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              ${eyebrow ? block('padding-bottom:14px;', eyebrow) : ''}
              ${body}
            </table>
          </td>
        </tr>
        <tr>
          <td align="center" style="font-family:${FONT};font-size:12px;line-height:18px;color:${COLORS.muted};padding:24px 8px 0 8px;">
            ${escapeHtml(footerNote)}<br>
            ${BRAND} &middot; Payments made simple
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
