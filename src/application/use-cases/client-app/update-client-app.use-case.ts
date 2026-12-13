// ─── Use Case: Update Client App (versioned) ──────────────────────────────

import { ConfigNotFoundError, InvalidRedirectUriError, InvalidServiceClientError } from '../../../domain/errors/domain-errors.js';
import type { ClientAppPatch, IClientAppRepository } from '../../../domain/repositories/client-app.repository.js';
import { planVersionedUpdate } from '../admin/versioned-update.js';
import { type ClientAppDetail, toClientAppDetail } from './get-client-app.use-case.js';
import { validateRedirectUrls } from './redirect-url-validator.js';

// Never add clientSecret (or anything derived from it) here.
export const CLIENT_APP_AUDIT_FIELDS = ['name', 'redirectUrls', 'scopes'] as const;

const SERVICE_SCOPE_PATTERN = /^[a-z][a-z0-9-]*:[a-z][a-z0-9-]*:[a-z0-9-]+$/;

export class UpdateClientAppUseCase {
  constructor(private readonly clientApps: IClientAppRepository) {}

  async execute(
    id: string,
    expectedVersion: number,
    patch: ClientAppPatch,
    actorId: string,
  ): Promise<ClientAppDetail> {
    const current = await this.clientApps.findById(id);
    if (!current) throw new ConfigNotFoundError('client_app', id);

    const isService = current.grantTypes.includes('client_credentials');
    if (patch.redirectUrls !== undefined) {
      if (isService) {
        if (patch.redirectUrls.length > 0) {
          throw new InvalidServiceClientError('A service client cannot have redirect URLs');
        }
      } else if (patch.redirectUrls.length === 0 || validateRedirectUrls(patch.redirectUrls) !== null) {
        throw new InvalidRedirectUriError();
      }
    }
    if (patch.scopes !== undefined && isService
      && (patch.scopes.length === 0 || !patch.scopes.every((s) => SERVICE_SCOPE_PATTERN.test(s)))) {
      throw new InvalidServiceClientError('A service client requires explicit scopes in the form service:action:resource');
    }

    const before = toClientAppDetail(current);
    const after: ClientAppDetail = {
      ...before,
      name: patch.name ?? before.name,
      redirectUrls: patch.redirectUrls ? [...patch.redirectUrls] : before.redirectUrls,
      scopes: patch.scopes ? [...patch.scopes] : before.scopes,
    };
    const changes = planVersionedUpdate(before, after, expectedVersion, CLIENT_APP_AUDIT_FIELDS);
    if (changes === null) return before;

    const updated = await this.clientApps.updateWithVersion(id, expectedVersion, patch, {
      actorId,
      action: 'client_app.updated',
      changes,
    });
    return toClientAppDetail(updated);
  }
}
