import type { ClientApp } from '../entities/client-app.entity.js';

/** Audit event written in the same transaction as the change. `changes` must never hold secrets. */
export interface ClientAppAudit {
  actorId: string;
  action: string;
  changes: Record<string, { from: unknown; to: unknown }>;
}

export interface ClientAppPatch {
  name?: string;
  redirectUrls?: string[];
  scopes?: string[];
}

export interface IClientAppRepository {
  create(clientApp: ClientApp): Promise<ClientApp>;
  findById(id: string): Promise<ClientApp | null>;
  findByClientId(clientId: string): Promise<ClientApp | null>;
  list(): Promise<ClientApp[]>;
  update(clientApp: ClientApp): Promise<ClientApp>;
  /** Atomic conditional update + audit. Throws ConfigNotFoundError or VersionConflictError. */
  updateWithVersion(
    id: string,
    expectedVersion: number,
    patch: ClientAppPatch,
    audit: ClientAppAudit,
  ): Promise<ClientApp>;
}
