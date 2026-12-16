import { pino } from 'pino';
import { config } from '../config/index.js';

export const logger = pino({
  level: config.logLevel,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers["x-dojah-signature"]',
      '*.otp',
      '*.code',
      '*.invoice',
      '*.token',
    ],
    censor: '[redacted]',
  },
  ...(config.isProduction ? {} : { transport: { target: 'pino-pretty', options: { colorize: true } } }),
});
