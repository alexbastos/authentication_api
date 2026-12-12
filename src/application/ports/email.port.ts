// ─── Application Port ─────────────────────────────────────────────────────
// Contract for email sending — implemented by infrastructure layer
// In development: console.log; In production: AWS SES, SendGrid, etc.

import type { ApplicationContext } from './application-registry.port.js';

export type EmailBrand = Pick<ApplicationContext, 'appUrl' | 'productName' | 'fromAddress' | 'logoUrl'>;

export interface IEmailService {
  sendVerificationEmail(to: string, name: string, token: string, brand: EmailBrand): Promise<void>;
  sendPasswordResetEmail(to: string, name: string, token: string, brand: EmailBrand): Promise<void>;
  sendMfaCode(to: string, name: string, code: string, brand?: EmailBrand): Promise<void>;
}
