import type { ApplicationConfig, ApplicationConfigPatch, NewApplicationConfig } from '../../../domain/entities/index.js';
import type { AdminAuditEvent } from '../../../domain/entities/index.js';
import type { IClientAppRepository } from '../../../domain/repositories/client-app.repository.js';
import { ConfigNotFoundError, InvalidApplicationConfigError, VersionConflictError } from '../../../domain/errors/domain-errors.js';
import { diffFields } from '../../../domain/services/config-diff.js';
import type { IAdminConfigRepository } from '../../ports/admin-config.repository.port.js';
import type { ApplicationContext } from '../../ports/application-registry.port.js';
import { validateApplicationConfig, type ValidationContext } from './application-config-validator.js';

export const APPLICATION_AUDIT_FIELDS = [
  'clientAppId',
  'appUrl',
  'productName',
  'fromAddress',
  'logoUrl',
  'products',
] as const satisfies readonly (keyof ApplicationConfig)[];

export interface ApplicationConfigDeps {
  repo: IAdminConfigRepository;
  clientApps: Pick<IClientAppRepository, 'findById'>;
  validation: ValidationContext;
  /** Entries known only to the environment (resolved through the env registry). */
  envApplications: () => ApplicationContext[];
  /** Called after a successful write; must not throw. */
  refreshSnapshot: () => Promise<void>;
}

export type ApplicationListItem = Omit<ApplicationConfig, 'version' | 'createdAt' | 'updatedAt' | 'updatedBy'> & {
  source: 'database' | 'env';
  version: number | null;
};

function invalid(messages: string[]): never {
  throw new InvalidApplicationConfigError(messages.join('; '));
}

async function checkClientApp(deps: ApplicationConfigDeps, clientAppId: string, selfId: string | null) {
  if (!(await deps.clientApps.findById(clientAppId))) invalid(['clientAppId does not exist']);
  const linked = (await deps.repo.listApplications()).find(
    (a) => a.clientAppId === clientAppId && a.applicationId !== selfId,
  );
  if (linked) invalid(['clientAppId is already linked to another application']);
}

export class ListApplicationConfigsUseCase {
  constructor(private readonly deps: ApplicationConfigDeps) {}

  async execute(): Promise<ApplicationListItem[]> {
    const rows = await this.deps.repo.listApplications();
    const db = new Set(rows.map((r) => r.applicationId));
    const items: ApplicationListItem[] = rows.map((r) => ({
      applicationId: r.applicationId,
      clientAppId: r.clientAppId,
      appUrl: r.appUrl,
      productName: r.productName,
      fromAddress: r.fromAddress,
      logoUrl: r.logoUrl,
      products: [...r.products],
      source: 'database',
      version: r.version,
    }));
    for (const env of this.deps.envApplications()) {
      if (env.id === null || db.has(env.id)) continue;
      items.push({
        applicationId: env.id,
        clientAppId: null,
        appUrl: env.appUrl,
        productName: env.productName,
        fromAddress: env.fromAddress,
        logoUrl: env.logoUrl,
        products: [...env.products],
        source: 'env',
        version: null,
      });
    }
    return items.sort((a, b) => a.applicationId.localeCompare(b.applicationId));
  }
}

export class GetApplicationConfigUseCase {
  constructor(private readonly deps: ApplicationConfigDeps) {}

  async execute(applicationId: string): Promise<ApplicationConfig> {
    const found = await this.deps.repo.getApplication(applicationId);
    if (!found) throw new ConfigNotFoundError('application', applicationId);
    return found;
  }
}

export class CreateApplicationConfigUseCase {
  constructor(private readonly deps: ApplicationConfigDeps) {}

  async execute(input: NewApplicationConfig, actorId: string): Promise<ApplicationConfig> {
    const errors = validateApplicationConfig(input, this.deps.validation);
    if (errors.length > 0) invalid(errors);
    if (input.clientAppId) await checkClientApp(this.deps, input.clientAppId, null);

    const draft = {
      applicationId: input.applicationId,
      clientAppId: input.clientAppId ?? null,
      appUrl: input.appUrl,
      productName: input.productName,
      fromAddress: input.fromAddress,
      logoUrl: input.logoUrl ?? null,
      products: [...input.products],
    };
    const changes = diffFields(null, draft, APPLICATION_AUDIT_FIELDS);
    const created = await this.deps.repo.createApplication(draft, {
      actorId,
      action: 'application.created',
      changes,
    });
    await this.deps.refreshSnapshot();
    return created;
  }
}

export class UpdateApplicationConfigUseCase {
  constructor(private readonly deps: ApplicationConfigDeps) {}

  async execute(
    applicationId: string,
    expectedVersion: number,
    patch: ApplicationConfigPatch,
    actorId: string,
  ): Promise<ApplicationConfig> {
    const before = await this.deps.repo.getApplication(applicationId);
    if (!before) throw new ConfigNotFoundError('application', applicationId);
    if (Object.keys(patch).length === 0) invalid(['no updatable fields provided']);

    const errors = validateApplicationConfig(patch, this.deps.validation);
    if (errors.length > 0) invalid(errors);
    if (patch.clientAppId) await checkClientApp(this.deps, patch.clientAppId, applicationId);

    const after = { ...before, ...patch, products: patch.products ? [...patch.products] : [...before.products] };
    if (expectedVersion !== before.version) throw new VersionConflictError();
    const changes = diffFields(before, after, APPLICATION_AUDIT_FIELDS);
    if (Object.keys(changes).length === 0) return before;
    const updated = await this.deps.repo.updateApplication(applicationId, expectedVersion, patch, {
      actorId,
      action: 'application.updated',
      changes,
    });
    await this.deps.refreshSnapshot();
    return updated;
  }
}

export class ApplicationConfigHistoryUseCase {
  constructor(private readonly deps: ApplicationConfigDeps) {}

  async execute(applicationId: string, limit: number): Promise<AdminAuditEvent[]> {
    if (!(await this.deps.repo.getApplication(applicationId))) {
      throw new ConfigNotFoundError('application', applicationId);
    }
    return this.deps.repo.listAuditEvents('application', applicationId, Math.min(Math.max(limit, 1), 100));
  }
}
