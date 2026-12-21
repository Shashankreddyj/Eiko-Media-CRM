import { describe, it, expect } from 'vitest';
import { normalizeDomain, normalizePhone, clean, likeEscape } from '../server/lib/validate.js';
import { passwordProblem } from '../server/lib/password.js';
import { toCsv } from '../server/lib/export.js';
import { can, permissionsFor } from '../server/lib/permissions.js';

describe('validation helpers', () => {
  it('normalizes domains', () => {
    expect(normalizeDomain('https://WWW.Example.com/path?x=1')).toBe('example.com');
    expect(normalizeDomain('example.com:8080')).toBe('example.com');
    expect(normalizeDomain('')).toBe('');
  });
  it('normalizes phones for duplicate matching', () => {
    expect(normalizePhone('+1 (555) 010-9999')).toBe('15550109999');
    expect(normalizePhone('12')).toBeNull();
  });
  it('strips control characters', () => {
    expect(clean('  hi\u0000 there\u0007 ')).toBe('hi there');
  });
  it('escapes LIKE wildcards', () => { expect(likeEscape('50%_off')).toBe('50\\%\\_off'); });
});

describe('password policy', () => {
  it('rejects weak passwords', () => {
    expect(passwordProblem('short')).toBeTruthy();
    expect(passwordProblem('alllowercase123')).toBeTruthy();
    expect(passwordProblem('Str0ngPassword!')).toBeNull();
  });
});

describe('csv export', () => {
  it('neutralises formula injection and escapes quotes', () => {
    const csv = toCsv([{ key: 'a', header: 'A' }], [{ a: '=HYPERLINK("x")' }, { a: 'plain, "quoted"' }]);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain('"plain, ""quoted"""');
  });
});

describe('permission matrix', () => {
  it('denies by default', () => {
    expect(can({ role: 'sales' }, 'users:manage')).toBe(false);
    expect(can({ role: 'client_viewer' }, 'portal:edit')).toBe(false);
    expect(can({ role: 'unknown' }, 'companies:read')).toBe(false);
    expect(can(null, 'companies:read')).toBe(false);
  });
  it('grants admin everything and clients only portal permissions', () => {
    expect(can({ role: 'admin' }, 'audit:read')).toBe(true);
    expect(permissionsFor('client_admin').every((p) => p.startsWith('portal:'))).toBe(true);
  });
});
