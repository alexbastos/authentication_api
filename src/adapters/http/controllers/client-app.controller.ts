// ─── Client App Controller ────────────────────────────────────────────────

import type { FastifyRequest, FastifyReply } from 'fastify';
import type { RegisterClientAppUseCase } from '../../../application/use-cases/client-app/register-client-app.use-case.js';
import type { ListClientAppsUseCase } from '../../../application/use-cases/client-app/list-client-apps.use-case.js';
import type { ClientAppHistoryUseCase, GetClientAppUseCase } from '../../../application/use-cases/client-app/get-client-app.use-case.js';
import type { UpdateClientAppUseCase } from '../../../application/use-cases/client-app/update-client-app.use-case.js';
import { actorId, requireIfMatch, sendVersioned } from '../admin-http.js';
import type {
  ClientAppHistoryQuery,
  ClientAppIdParams,
  RegisterClientAppBody,
  UpdateClientAppBody,
} from '../schemas/client-app.schema.js';

export class ClientAppController {
  constructor(
    private readonly registerClientAppUC: RegisterClientAppUseCase,
    private readonly listClientAppsUC: ListClientAppsUseCase,
    private readonly getClientAppUC: GetClientAppUseCase,
    private readonly updateClientAppUC: UpdateClientAppUseCase,
    private readonly historyUC: ClientAppHistoryUseCase,
  ) {}

  async register(request: FastifyRequest<{ Body: RegisterClientAppBody }>, reply: FastifyReply) {
    const result = await this.registerClientAppUC.execute({
      name: request.body.name,
      redirectUrls: request.body.redirectUrls,
      grantTypes: request.body.grantTypes,
      scopes: request.body.scopes,
      tokenEndpointAuth: request.body.tokenEndpointAuth,
      serviceAudience: request.body.serviceAudience,
      requesterRole: request.user!.role,
    });

    return reply.status(201).send(result);
  }

  async list(request: FastifyRequest, reply: FastifyReply) {
    const result = await this.listClientAppsUC.execute(request.user!.role);
    return reply.status(200).send(result);
  }

  async get(request: FastifyRequest<{ Params: ClientAppIdParams }>, reply: FastifyReply) {
    return sendVersioned(reply, await this.getClientAppUC.execute(request.params.id));
  }

  async update(
    request: FastifyRequest<{ Params: ClientAppIdParams; Body: UpdateClientAppBody }>,
    reply: FastifyReply,
  ) {
    const updated = await this.updateClientAppUC.execute(
      request.params.id,
      requireIfMatch(request),
      request.body,
      actorId(request),
    );
    return sendVersioned(reply, updated);
  }

  async history(
    request: FastifyRequest<{ Params: ClientAppIdParams; Querystring: ClientAppHistoryQuery }>,
    reply: FastifyReply,
  ) {
    return reply.send(await this.historyUC.execute(request.params.id, request.query.limit ?? 20));
  }
}
