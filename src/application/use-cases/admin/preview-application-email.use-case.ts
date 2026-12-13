import type { ApplicationConfigPatch } from '../../../domain/entities/index.js';
import { ConfigNotFoundError, InvalidApplicationConfigError } from '../../../domain/errors/domain-errors.js';
import type { IAdminConfigRepository } from '../../ports/admin-config.repository.port.js';
import type { IApplicationRegistry } from '../../ports/application-registry.port.js';
import type { EmailPreview, IEmailPreviewRenderer } from '../../ports/email-preview.port.js';
import type { EmailBrand } from '../../ports/email.port.js';
import { type ValidationContext, validateApplicationConfig } from './application-config-validator.js';

export interface PreviewApplicationEmailDeps {
  repo: Pick<IAdminConfigRepository, 'getApplication'>;
  registry: IApplicationRegistry;
  validation: ValidationContext;
  renderer: IEmailPreviewRenderer;
}

export type ApplicationEmailPreview = EmailPreview & { fromAddress: string };

/** Pure read: merges the draft over the effective config, validates and renders. Writes nothing. */
export class PreviewApplicationEmailUseCase {
  constructor(private readonly deps: PreviewApplicationEmailDeps) {}

  async execute(
    applicationId: string,
    kind: 'verify' | 'reset',
    draft: ApplicationConfigPatch = {},
  ): Promise<ApplicationEmailPreview> {
    const base = await this.effective(applicationId);
    const merged = {
      ...base,
      ...(draft.appUrl !== undefined ? { appUrl: draft.appUrl } : {}),
      ...(draft.productName !== undefined ? { productName: draft.productName } : {}),
      ...(draft.fromAddress !== undefined ? { fromAddress: draft.fromAddress } : {}),
      ...(draft.logoUrl !== undefined ? { logoUrl: draft.logoUrl } : {}),
      ...(draft.products !== undefined ? { products: [...draft.products] } : {}),
    };
    const errors = validateApplicationConfig(merged, this.deps.validation);
    if (errors.length > 0) throw new InvalidApplicationConfigError(errors.join('; '));

    const brand: EmailBrand = {
      appUrl: merged.appUrl,
      productName: merged.productName,
      fromAddress: merged.fromAddress,
      logoUrl: merged.logoUrl,
    };
    return { ...this.deps.renderer.render(kind, brand), fromAddress: merged.fromAddress };
  }

  private async effective(applicationId: string) {
    const row = await this.deps.repo.getApplication(applicationId);
    if (row) {
      return {
        appUrl: row.appUrl,
        productName: row.productName,
        fromAddress: row.fromAddress,
        logoUrl: row.logoUrl,
        products: [...row.products],
      };
    }
    const ctx = this.deps.registry.resolve(applicationId);
    if (!ctx) throw new ConfigNotFoundError('application', applicationId);
    return {
      appUrl: ctx.appUrl,
      productName: ctx.productName,
      fromAddress: ctx.fromAddress,
      logoUrl: ctx.logoUrl,
      products: [...ctx.products],
    };
  }
}
