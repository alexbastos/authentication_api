import type { FastifyReply, FastifyRequest } from 'fastify';
import type {
  ApplicationConfigHistoryUseCase,
  CreateApplicationConfigUseCase,
  GetApplicationConfigUseCase,
  ListApplicationConfigsUseCase,
  UpdateApplicationConfigUseCase,
} from '../../../application/use-cases/admin/manage-application-config.use-case.js';
import { actorId, requireIfMatch, sendVersioned } from '../admin-http.js';
import type {
  ApplicationIdParams,
  CreateApplicationBody,
  HistoryQuery,
  UpdateApplicationBody,
} from '../schemas/admin-application.schema.js';

export class AdminApplicationController {
  constructor(
    private readonly listUC: ListApplicationConfigsUseCase,
    private readonly getUC: GetApplicationConfigUseCase,
    private readonly createUC: CreateApplicationConfigUseCase,
    private readonly updateUC: UpdateApplicationConfigUseCase,
    private readonly historyUC: ApplicationConfigHistoryUseCase,
  ) {}

  async list(_request: FastifyRequest, reply: FastifyReply) {
    return reply.send(await this.listUC.execute());
  }

  async get(request: FastifyRequest<{ Params: ApplicationIdParams }>, reply: FastifyReply) {
    const app = await this.getUC.execute(request.params.applicationId);
    return sendVersioned(reply, app);
  }

  async create(request: FastifyRequest<{ Body: CreateApplicationBody }>, reply: FastifyReply) {
    const app = await this.createUC.execute(request.body, actorId(request));
    return sendVersioned(reply, app, 201);
  }

  async update(
    request: FastifyRequest<{ Params: ApplicationIdParams; Body: UpdateApplicationBody }>,
    reply: FastifyReply,
  ) {
    const app = await this.updateUC.execute(
      request.params.applicationId,
      requireIfMatch(request),
      request.body,
      actorId(request),
    );
    return sendVersioned(reply, app);
  }

  async history(
    request: FastifyRequest<{ Params: ApplicationIdParams; Querystring: HistoryQuery }>,
    reply: FastifyReply,
  ) {
    return reply.send(await this.historyUC.execute(request.params.applicationId, request.query.limit ?? 20));
  }
}
