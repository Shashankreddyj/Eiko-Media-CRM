import { HttpError } from '../lib/errors.js';
import { logger } from '../logger.js';
import multer from 'multer';

export function notFoundHandler(_req, _res, next) { next(new HttpError(404, 'not_found', 'Route not found')); }

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
  }
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: { code: 'upload_error', message: err.code === 'LIMIT_FILE_SIZE' ? 'File is too large' : 'Upload failed' } });
  }
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'bad_json', message: 'Malformed JSON body' } });
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: { code: 'too_large', message: 'Payload too large' } });
  if (err?.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: { code: 'conflict', message: 'A record with these unique values already exists' } });
  if (typeof err?.code === 'string' && err.code.startsWith('SQLITE_CONSTRAINT')) return res.status(400).json({ error: { code: 'constraint', message: 'The data violates a database constraint' } });
  // never leak internals
  (req.log || logger).error({ err }, 'unhandled error');
  res.status(500).json({ error: { code: 'internal', message: 'Something went wrong. Please try again.' } });
}

export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
