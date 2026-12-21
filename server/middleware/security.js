import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config } from '../config.js';

export const securityHeaders = helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:'],
      fontSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'none'"],
      formAction: ["'self'"],
      ...(config.isProd ? { upgradeInsecureRequests: [] } : {}),
    },
  },
  crossOriginEmbedderPolicy: false,
  hsts: config.isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
  referrerPolicy: { policy: 'same-origin' },
});

const noop = (_req, _res, next) => next();
const mk = (opts) => (config.rateLimit.disabled ? noop : rateLimit({ standardHeaders: true, legacyHeaders: false, ...opts }));

export const apiLimiter = mk({ windowMs: 60_000, limit: config.rateLimit.apiMax,
  message: { error: { code: 'rate_limited', message: 'Too many requests, slow down.' } } });
export const authLimiter = mk({ windowMs: 15 * 60_000, limit: config.rateLimit.loginMax,
  message: { error: { code: 'rate_limited', message: 'Too many attempts. Try again in a few minutes.' } } });
export const exportLimiter = mk({ windowMs: 60_000, limit: 20,
  message: { error: { code: 'rate_limited', message: 'Too many exports. Try again shortly.' } } });
