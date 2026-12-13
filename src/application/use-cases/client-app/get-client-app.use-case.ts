// ─── Use Cases: Client App detail and history ─────────────────────────────

import type { AdminAuditEvent } from '../../../domain/entities/index.js';
import type { ClientApp } from '../../../domain/entities/client-app.entity.js';
import { ConfigNotFoundError } from '../../../domain/errors/domain-errors.js';
import type { IClientAppRepository } from '../../../domain/repositories/client-app.repository.js';
import type { IAdminConfigRepository } from '../../ports/admin-config.repository.port.js';

/** Admin view of a client app. Deliberately has no secret field. */
export interface ClientAppDetail {
  id: string;
  name: string;
  clientId: string;
  redirectUrls: string[];
  grantTypes: string[];
  scopes: string[];
  tokenEndpointAuth: string;
  serviceAudience: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  version: number;
}

export function toClientAppDetail(app: ClientApp): ClientAppDetail {
  return {
    id: app.id,
    name: app.name,
    clientId: app.clientId,
    redirectUrls: [...app.redirectUrls],
    grantTypes: [...app.grantTypes],
    scopes: [...app.scopes],
    tokenEndpointAuth: app.tokenEndpointAuth,
    serviceAudience: app.serviceAudience,
    isActive: app.isActive,
    createdAt: app.createdAt,
    updatedAt: app.updatedAt,
    version: app.version,
  };
}

export class GetClientAppUseCase {
  constructor(private readonly clientApps: Pick<IClientAppRepository, 'findById'>) {}

  async execute(id: string): Promise<ClientAppDetail> {
    const app = await this.clientApps.findById(id);
    if (!app) throw new ConfigNotFoundError('client_app', id);
    return toClientAppDetail(app);
  }
}

export class ClientAppHistoryUseCase {
  constructor(
    private readonly clientApps: Pick<IClientAppRepository, 'findById'>,
    private readonly repo: Pick<IAdminConfigRepository, 'listAuditEvents'>,
  ) {}

  async execute(id: string, limit: number): Promise<AdminAuditEvent[]> {
    if (!(await this.clientApps.findById(id))) throw new ConfigNotFoundError('client_app', id);
    return this.repo.listAuditEvents('client_app', id, Math.min(Math.max(limit, 1), 100));
  }
}
