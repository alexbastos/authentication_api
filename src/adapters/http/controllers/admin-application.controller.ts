import type { FastifyReply, FastifyRequest } from 'fastify';
import { PreconditionRequiredError } from '../../../domain/errors/domain-errors.js';
import type {
  ApplicationConfigHistoryUseCase,
  CreateApplicationConfigUseCase,
  GetApplicationConfigUseCase,
  ListApplicationConfigsUseCase,
  UpdateApplicationConfigUseCase,
} from '../../../application/use-cases/admin/manage-application-config.use-case.js';
import { formatEtag, parseIfMatch } from '../etag.js';
import type {
  ApplicationIdParams,
  CreateApplicationBody,
  HistoryQuery,
  UpdateApplicationBody,
} from '../schemas/admin-application.schema.js';

function actorId(request: FastifyRequest): string {
  const sub = request.user?.sub;
  if (!sub) throw new Error('Authenticated user missing on admin route');
  return sub;
}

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
    return reply.header('ETag', formatEtag(app.version)).send(app);
  }

  async create(request: FastifyRequest<{ Body: CreateApplicationBody }>, reply: FastifyReply) {
    const app = await this.createUC.execute(request.body, actorId(request));
    return reply.status(201).header('ETag', formatEtag(app.version)).send(app);
  }

  async update(
    request: FastifyRequest<{ Params: ApplicationIdParams; Body: UpdateApplicationBody }>,
    reply: FastifyReply,
  ) {
    const expected = parseIfMatch(request.headers['if-match']);
    if (expected === null) throw new PreconditionRequiredError();
    const app = await this.updateUC.execute(request.params.applicationId, expected, request.body, actorId(request));
    return reply.header('ETag', formatEtag(app.version)).send(app);
  }

  async history(
    request: FastifyRequest<{ Params: ApplicationIdParams; Querystring: HistoryQuery }>,
    reply: FastifyReply,
  ) {
    return reply.send(await this.historyUC.execute(request.params.applicationId, request.query.limit ?? 20));
  }
}
