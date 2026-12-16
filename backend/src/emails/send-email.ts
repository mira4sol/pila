import { Resend } from 'resend';
import { config } from '../config/index.js';
import { upstreamError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

const resend = new Resend(config.email.resendApiKey);

export const sendEmail = async ({ to, subject, html, text }: OutgoingEmail): Promise<void> => {
  const { error } = await resend.emails.send({ from: config.email.from, to, subject, html, text });
  if (error) {
    // Resend's message explains config problems (unverified domain, sandbox recipient); it never contains the body.
    logger.error(
      { provider: 'resend', errorName: error.name, reason: error.message },
      'Email delivery failed',
    );
    throw upstreamError('Could not send email, try again shortly');
  }
};
