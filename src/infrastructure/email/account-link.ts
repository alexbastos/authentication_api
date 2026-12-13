import type { EmailBrand } from '../../application/ports/email.port.js';

const PATHS = { verify: 'verify-email', reset: 'reset-password' } as const;

/** Single source of truth for the link sent in account e-mails (real sends and admin preview). */
export function buildAccountLink(brand: Pick<EmailBrand, 'appUrl'>, kind: 'verify' | 'reset', token: string): string {
  return `${brand.appUrl.trim().replace(/\/+$/, '')}/${PATHS[kind]}?token=${encodeURIComponent(token)}`;
}
