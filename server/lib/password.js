import bcrypt from 'bcryptjs';
import { config } from '../config.js';

export const hashPassword = (pw) => bcrypt.hash(pw, config.bcryptRounds);
export const verifyPassword = (pw, hash) => (hash ? bcrypt.compare(pw, hash) : bcrypt.compare(pw, '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvali'));

/** Returns an error string or null. */
export function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < 10) return 'Password must be at least 10 characters';
  if (pw.length > 128) return 'Password is too long';
  if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw) || !/\d/.test(pw)) return 'Password needs upper-case, lower-case and a number';
  return null;
}
