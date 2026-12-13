import type { EmailPreview, IEmailPreviewRenderer } from '../../application/ports/email-preview.port.js';
import type { EmailBrand } from '../../application/ports/email.port.js';
import { buildAccountLink } from './account-link.js';
import { renderAccountEmail } from './templates/account-email.template.js';

export const PREVIEW_TOKEN = 'PREVIEW';
export const PREVIEW_RECIPIENT_NAME = 'Nome de exemplo';

export class TemplateEmailPreviewRenderer implements IEmailPreviewRenderer {
  constructor(private readonly passwordResetExpiryHours = 1) {}

  render(kind: 'verify' | 'reset', brand: EmailBrand): EmailPreview {
    const link = buildAccountLink(brand, kind, PREVIEW_TOKEN);
    const content = renderAccountEmail(kind, {
      name: PREVIEW_RECIPIENT_NAME,
      link,
      brand,
      ...(kind === 'reset' ? { expiresInHours: this.passwordResetExpiryHours } : {}),
    });
    return { ...content, link };
  }
}
