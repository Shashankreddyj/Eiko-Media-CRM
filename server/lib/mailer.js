import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { logger } from '../logger.js';

let transport;
export function mailEnabled() { return !!config.smtp.host; }

/** Sends transactional email (invites / resets) when SMTP is configured. Returns true if sent. */
export async function sendMail({ to, subject, text }) {
  if (!mailEnabled()) { logger.info({ to, subject }, 'SMTP not configured – email not sent'); return false; }
  transport ??= nodemailer.createTransport({
    host: config.smtp.host, port: config.smtp.port, secure: config.smtp.port === 465,
    auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
  });
  try { await transport.sendMail({ from: config.smtp.from, to, subject, text }); return true; }
  catch (e) { logger.error({ err: e }, 'mail failed'); return false; }
}
