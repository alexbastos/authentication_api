// ─── Console Email Service ────────────────────────────────────────────────
// Development implementation of IEmailService
// Logs emails to console instead of sending them.
// In production, replace with AWS SES, Resend, or SendGrid implementation.

import type { EmailBrand, IEmailService } from '../../application/ports/email.port.js';

export class ConsoleEmailService implements IEmailService {
  async sendVerificationEmail(to: string, name: string, token: string, _brand: EmailBrand): Promise<void> {
    const line = '═'.repeat(60);
    console.log(`\n${line}`);
    console.log('[EMAIL] 📧 Verificação de Conta');
    console.log(`Para: ${to} (${name})`);
    console.log(`Assunto: Confirme seu endereço de e-mail`);
    console.log(`Token: ${token}`);
    console.log(`[Dica] No frontend, chame: POST /authentication_api/api/v1/auth/verify-email { token: "<token>" }`);
    console.log(`${line}\n`);
  }

  async sendPasswordResetEmail(to: string, name: string, token: string, _brand: EmailBrand): Promise<void> {
    const line = '═'.repeat(60);
    console.log(`\n${line}`);
    console.log('[EMAIL] 🔑 Redefinição de Senha');
    console.log(`Para: ${to} (${name})`);
    console.log(`Assunto: Redefinir sua senha`);
    console.log(`Token: ${token}`);
    console.log(`[Dica] No frontend, chame: POST /authentication_api/api/v1/auth/reset-password { token: "<token>", newPassword: "..." }`);
    console.log(`Expira em: 1 hora`);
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
