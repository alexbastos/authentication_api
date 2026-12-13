import type { EmailBrand } from './email.port.js';

export interface EmailPreview {
  subject: string;
  html: string;
  text: string;
  link: string;
}

export interface IEmailPreviewRenderer {
  /** Renders the account e-mail with sample data; the link token is the literal `PREVIEW`. */
  render(kind: 'verify' | 'reset', brand: EmailBrand): EmailPreview;
}
