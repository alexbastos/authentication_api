// ─── Console Email Service ────────────────────────────────────────────────
// Development implementation of IEmailService
// Logs emails to console instead of sending them.
// In production, replace with AWS SES, Resend, or SendGrid implementation.

import type { EmailBrand, IEmailService } from '../../application/ports/email.port.js';

function brandedLink(brand: EmailBrand, path: string, token: string): string {
  return `${brand.appUrl.trim().replace(/\/+$/, '')}/${path}?token=${encodeURIComponent(token)}`;
}

export class ConsoleEmailService implements IEmailService {
  constructor(private readonly passwordResetExpiryHours = 1) {}

  async sendVerificationEmail(to: string, name: string, token: string, brand: EmailBrand): Promise<void> {
    const line = '═'.repeat(60);
    console.log(`\n${line}`);
    console.log('[EMAIL] 📧 Verificação de Conta');
    console.log(`Para: ${to} (${name})`);
    console.log(`De: ${brand.fromAddress}`);
    console.log(`Produto: ${brand.productName}`);
    console.log(`Assunto: Confirme seu endereço de e-mail - ${brand.productName}`);
    console.log(`Link: ${brandedLink(brand, 'verify-email', token)}`);
    console.log(`Token: ${token}`);
    console.log(`[Dica] No frontend, chame: POST /authentication_api/api/v1/auth/verify-email { token: "<token>" }`);
    console.log(`${line}\n`);
  }

  async sendPasswordResetEmail(to: string, name: string, token: string, brand: EmailBrand): Promise<void> {
    const line = '═'.repeat(60);
    console.log(`\n${line}`);
    console.log('[EMAIL] 🔑 Redefinição de Senha');
    console.log(`Para: ${to} (${name})`);
    console.log(`De: ${brand.fromAddress}`);
    console.log(`Produto: ${brand.productName}`);
    console.log(`Assunto: Redefinição de Senha - ${brand.productName}`);
    console.log(`Link: ${brandedLink(brand, 'reset-password', token)}`);
    console.log(`Token: ${token}`);
    console.log(`[Dica] No frontend, chame: POST /authentication_api/api/v1/auth/reset-password { token: "<token>", newPassword: "..." }`);
    const hours = this.passwordResetExpiryHours;
    console.log(`Expira em: ${hours} ${hours === 1 ? 'hora' : 'horas'}`);
    console.log(`${line}\n`);
  }

  async sendMfaCode(to: string, name: string, code: string, _brand?: EmailBrand): Promise<void> {
    const line = '═'.repeat(60);
    console.log(`\n${line}`);
    console.log('[EMAIL] 🔐 Código de Verificação 2FA');
    console.log(`Para: ${to} (${name})`);
    console.log(`Assunto: Seu código de verificação`);
    console.log(`Código: ${code}`);
    console.log(`[Dica] Use este código no endpoint: POST /authentication_api/api/v1/auth/mfa/verify`);
    console.log(`Expira em: 10 minutos`);
    console.log(`${line}\n`);
  }
}
