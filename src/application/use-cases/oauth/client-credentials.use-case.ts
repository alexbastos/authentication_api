// ─── Use Case: OAuth client_credentials (service clients) ─────────────────

import { randomBytes } from 'node:crypto';
import type { IClientAppRepository } from '../../../domain/repositories/client-app.repository.js';
import type { ITokenManager } from '../../ports/token-manager.port.js';
import type { IHasher } from '../../ports/hasher.port.js';
import { InvalidOAuthClientError, InvalidScopeError } from '../../../domain/errors/domain-errors.js';

export interface ClientCredentialsInput {
  clientId: string;
  clientSecret?: string;
  clientAuthMethod: 'basic' | 'post' | 'none';
  scope?: string;
}

export interface ClientCredentialsOutput {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  scope: string;
  /** Internal only (for audit logging); controllers must not send it to clients. */
  audience: string;
}

export class ClientCredentialsUseCase {
  private dummyHash?: Promise<string>;

  constructor(
    private readonly clientAppRepository: IClientAppRepository,
    private readonly tokenManager: ITokenManager,
    private readonly hasher: IHasher,
  ) {}

  async execute(input: ClientCredentialsInput): Promise<ClientCredentialsOutput> {
    const clientApp = await this.clientAppRepository.findByClientId(input.clientId);

    if (!clientApp) {
      // Spend the same bcrypt time as a real client so existence does not leak by timing.
      await this.hasher.compare(input.clientSecret ?? '', await this.getDummyHash());
      throw new InvalidOAuthClientError();
    }

    const requiredMethod = clientApp.tokenEndpointAuth === 'client_secret_basic'
      ? 'basic'
      : clientApp.tokenEndpointAuth === 'client_secret_post'
        ? 'post'
        : null;

    const secretValid = await this.hasher.compare(input.clientSecret ?? '', clientApp.clientSecret);

    if (
      !clientApp.isActive
      || !clientApp.grantTypes.includes('client_credentials')
      || !clientApp.serviceAudience
      || requiredMethod === null
      || input.clientAuthMethod !== requiredMethod
      || !input.clientSecret
      || !secretValid
    ) {
      throw new InvalidOAuthClientError();
    }

    const clientScopes = [...clientApp.scopes];
    let scopes = clientScopes;
    if (input.scope !== undefined) {
      const requested = input.scope.split(' ').filter(Boolean);
      if (requested.length === 0 || !requested.every((s) => clientScopes.includes(s))) {
        throw new InvalidScopeError();
      }
      scopes = [...new Set(requested)];
    }

    const { token, expiresIn } = await this.tokenManager.generateServiceToken({
      clientId: clientApp.clientId,
      audience: clientApp.serviceAudience,
      scopes,
    });

    return {
      access_token: token,
      token_type: 'Bearer',
      expires_in: expiresIn,
      scope: scopes.join(' '),
      audience: clientApp.serviceAudience,
    };
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= this.hasher.hash(randomBytes(16).toString('hex'));
    return this.dummyHash;
  }
}
