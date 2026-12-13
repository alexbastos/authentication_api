import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import type { EmailBrand, IEmailService } from '../../application/ports/email.port.js';
import { escapeHtml, renderAccountEmail } from './templates/account-email.template.js';

export class AwsSesEmailService implements IEmailService {
  private readonly client: SESClient;
  private readonly sourceEmail: string;

  constructor(
    sourceEmail: string,
    region: string,
    endpointUrl?: string,
    private readonly passwordResetExpiryHours = 1,
  ) {
    this.sourceEmail = sourceEmail;
    // Em produção via EC2 Instance Profile, as credenciais são resolvidas automaticamente
    // Em dev com LocalStack, o endpointUrl redireciona para o mock local
    this.client = new SESClient({
      region,
      ...(endpointUrl ? { endpoint: endpointUrl } : {}),
    });
  }

  async sendVerificationEmail(to: string, name: string, token: string, brand: EmailBrand): Promise<void> {
    const link = `${brand.appUrl.trim().replace(/\/+$/, '')}/verify-email?token=${encodeURIComponent(token)}`;
    await this.deliver(to, brand.fromAddress, renderAccountEmail('verify', { name, link, brand }), 'e-mail de verificação');
  }

  async sendPasswordResetEmail(to: string, name: string, token: string, brand: EmailBrand): Promise<void> {
    const link = `${brand.appUrl.trim().replace(/\/+$/, '')}/reset-password?token=${encodeURIComponent(token)}`;
    await this.deliver(to, brand.fromAddress, renderAccountEmail('reset', { name, link, brand, expiresInHours: this.passwordResetExpiryHours }), 'e-mail de redefinição de senha');
  }

  private async deliver(
    to: string,
    source: string,
    content: { subject: string; html: string; text: string },
    what: string,
  ): Promise<void> {
    const command = new SendEmailCommand({
      Source: source,
      Destination: { ToAddresses: [to] },
      Message: {
        Subject: { Data: content.subject, Charset: 'UTF-8' },
        Body: {
          Html: { Data: content.html, Charset: 'UTF-8' },
          Text: { Data: content.text, Charset: 'UTF-8' },
        },
      },
    });

    try {
      await this.client.send(command);
    } catch {
      console.error(`[AWS SES] Falha ao enviar ${what}`);
      throw new Error('Falha ao enviar e-mail. Verifique o provedor.');
    }
  }

  async sendMfaCode(to: string, name: string, code: string, brand?: EmailBrand): Promise<void> {
    const command = new SendEmailCommand({
      Source: brand?.fromAddress ?? this.sourceEmail,
      Destination: {
        ToAddresses: [to],
      },
      Message: {
        Subject: {
          Data: 'Seu código de verificação',
          Charset: 'UTF-8',
        },
        Body: {
          Html: {
            Data: `
              <h2>Olá, ${escapeHtml(name)}.</h2>
              <p>Seu código de verificação em duas etapas é:</p>
              <h1 style="letter-spacing: 8px; font-size: 36px; text-align: center; padding: 16px; background: #f4f4f4; border-radius: 8px;">${escapeHtml(code)}</h1>
              <p>Este código expira em <strong>10 minutos</strong>.</p>
              <p><small>Se você não solicitou este código, ignore este e-mail.</small></p>
            `,
            Charset: 'UTF-8',
          },
          Text: {
            Data: `Olá, ${name}.\n\nSeu código de verificação 2FA é: ${code}\n\nEste código expira em 10 minutos.`,
            Charset: 'UTF-8',
          },
        },
      },
    });

    try {
      await this.client.send(command);
    } catch {
      console.error('[AWS SES] Falha ao enviar código MFA');
      throw new Error('Falha ao enviar e-mail. Verifique o provedor.');
    }
  }
}
