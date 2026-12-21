import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { badRequest } from './errors.js';

fs.mkdirSync(config.uploadDir, { recursive: true });

const ALLOWED = {
  '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.txt': 'text/plain', '.csv': 'text/csv', '.doc': 'application/msword', '.xls': 'application/vnd.ms-excel',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.zip': 'application/zip',
};
const INLINE_SAFE = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp']);

export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: 1 },
  fileFilter(_req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED[ext]) return cb(badRequest(`File type ${ext || '(none)'} is not allowed`));
    cb(null, true);
  },
});

/** Writes an in-memory upload to disk under a random name. The original name is only ever metadata. */
export function saveUploaded(file) {
  const ext = path.extname(file.originalname).toLowerCase();
  const stored = `${crypto.randomUUID()}${ext}`;
  fs.writeFileSync(path.join(config.uploadDir, stored), file.buffer, { mode: 0o640 });
  const original = path.basename(file.originalname).replace(/[^\w.\- ()]/g, '_').slice(0, 200);
  return { stored_name: stored, mime_type: ALLOWED[ext], size_bytes: file.size, original };
}
export function removeStored(name) {
  if (!name || name.includes('/') || name.includes('\\') || name.includes('..')) return;
  fs.rm(path.join(config.uploadDir, name), { force: true }, () => {});
}
export function storedPath(name) {
  if (!name || name.includes('/') || name.includes('\\') || name.includes('..')) return null;
  return path.join(config.uploadDir, name);
}
export const isInlineSafe = (mime) => INLINE_SAFE.has(mime);
