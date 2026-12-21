import pino from 'pino';
import { config } from './config.js';

export const logger = pino({
  level: config.logLevel,
  redact: {
    paths: ['req.headers.cookie', 'req.headers.authorization', 'req.headers["x-csrf-token"]',
      '*.password', '*.password_hash', '*.token', 'res.headers["set-cookie"]'],
    censor: '[redacted]',
  },
});
