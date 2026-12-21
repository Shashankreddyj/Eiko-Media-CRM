import { z } from 'zod';
import { HttpError } from './errors.js';

// strip control characters (keep \n \t) and trim – basic input sanitisation; output is escaped by the UI
// eslint-disable-next-line no-control-regex
const CTRL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
export const clean = (s) => s.replace(CTRL, '').trim();

export const str = (max = 255) => z.string().transform(clean).pipe(z.string().max(max));
export const reqStr = (max = 255) => z.string().transform(clean).pipe(z.string().min(1, 'Required').max(max));
export const optStr = (max = 255) => z.preprocess((v) => (v === '' || v === undefined ? null : v), z.string().transform(clean).pipe(z.string().max(max)).nullable()).transform((v) => (v === '' ? null : v));
export const optUrl = () => z.preprocess((v) => (v === '' || v == null ? null : v),
  z.string().transform(clean).pipe(z.string().max(2048).refine((u) => { try { return ['http:', 'https:'].includes(new URL(u).protocol); } catch { return false; } }, 'Must be a valid http(s) URL')).nullable());
export const optDate = () => z.preprocess((v) => (v === '' || v == null ? null : v), z.string().regex(/^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/, 'Invalid date').nullable());
export const optEmail = () => z.preprocess((v) => (v === '' || v == null ? null : v), z.string().transform((s) => clean(s).toLowerCase()).pipe(z.string().email('Invalid email').max(254)).nullable());
export const optNum = () => z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().finite().min(0).max(1e12).nullable());
export const bool = () => z.preprocess((v) => v === true || v === 1 || v === '1' || v === 'true', z.boolean());
export const id = () => z.coerce.number().int().positive();

export function parse(schema, data) {
  const r = schema.safeParse(data ?? {});
  if (!r.success) {
    const details = {};
    for (const i of r.error.issues) details[i.path.join('.') || '_'] = i.message;
    throw new HttpError(422, 'validation_error', 'Validation failed', details);
  }
  return r.data;
}

export const pagination = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export function normalizeDomain(input) {
  if (!input) return '';
  let s = String(input).trim().toLowerCase();
  s = s.replace(/^[a-z]+:\/\//, '').replace(/^www\./, '');
  s = s.split(/[/?#]/)[0].split(':')[0];
  return s;
}
export function normalizePhone(p) {
  if (!p) return null;
  const d = String(p).replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');
  const digits = d.replace(/\D/g, '');
  return digits.length >= 6 ? digits : null;
}
export function likeEscape(s) { return s.replace(/[\\%_]/g, (c) => '\\' + c); }
