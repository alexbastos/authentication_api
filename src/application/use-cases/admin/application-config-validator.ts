// ─── Application config validator ─────────────────────────────────────────
// Pure: returns human-readable messages, never echoing raw URLs.

export interface ApplicationConfigInput {
  appUrl?: string;
  logoUrl?: string | null;
  fromAddress?: string;
  products?: string[];
}

export interface ValidationContext {
  production: boolean;
  allowedSenderDomains: string[];
  productExists: (id: string) => boolean;
}

export function validateUrl(
  label: string,
  value: string,
  opts: { production: boolean; allowLocalHttp: boolean },
): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return `${label} is not a valid URL`;
  }
  if (url.username || url.password) return `${label} must not contain credentials`;
  if (url.hash) return `${label} must not contain a fragment`;
  if (url.protocol === 'https:') return null;
  const localHttp = url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
  if (localHttp && opts.allowLocalHttp && !opts.production) return null;
  return `${label} must use https`;
}

export function validateApplicationConfig(input: ApplicationConfigInput, ctx: ValidationContext): string[] {
  const errors: string[] = [];
  if (input.appUrl !== undefined) {
    const e = validateUrl('appUrl', input.appUrl, { production: ctx.production, allowLocalHttp: true });
    if (e) errors.push(e);
  }
  if (input.logoUrl !== undefined && input.logoUrl !== null) {
    const e = validateUrl('logoUrl', input.logoUrl, { production: ctx.production, allowLocalHttp: false });
    if (e) errors.push(e);
  }
  if (input.fromAddress !== undefined && ctx.production) {
    const domain = input.fromAddress.includes('@')
      ? input.fromAddress.slice(input.fromAddress.lastIndexOf('@') + 1).replace(/>$/, '').trim().toLowerCase()
      : '';
    const allowed = ctx.allowedSenderDomains.map((d) => d.toLowerCase());
    if (!domain || !allowed.includes(domain)) errors.push('fromAddress domain is not an allowed sender domain');
  }
  if (input.products !== undefined) {
    for (const id of input.products) {
      if (!ctx.productExists(id)) errors.push(`unknown product: ${id.slice(0, 80)}`);
    }
  }
  return errors;
}
