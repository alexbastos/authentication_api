// ─── Admin Application Routes ─────────────────────────────────────────────

import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { Role } from '../../../domain/entities/role.entity.js';
import type { AdminApplicationController } from '../controllers/admin-application.controller.js';
import { createRoleMiddleware } from '../middlewares/role.middleware.js';
import {
  ApplicationIdParamsSchema,
  CreateApplicationBodySchema,
  EmailPreviewBodySchema,
  EmailPreviewResponseSchema,
  HistoryQuerySchema,
  UpdateApplicationBodySchema,
} from '../schemas/admin-application.schema.js';
import { strictBodyValidatorCompiler } from '../strict-validator.js';
import { ErrorResponseSchema } from '../schemas/auth.schema.js';

const BASE = '/authentication_api/api/v1/admin/applications';
const MUTATION_RATE_LIMIT = { rateLimit: { max: 60, timeWindow: '1 minute' } };

export function registerAdminApplicationRoutes(
  app: FastifyInstance,
  controller: AdminApplicationController,
  authMiddleware: preHandlerHookHandler,
  mfaRequiredMiddleware: preHandlerHookHandler,
) {
  const preHandler = [authMiddleware, createRoleMiddleware(Role.ADMIN), mfaRequiredMiddleware];
  const errors = {
    400: ErrorResponseSchema,
    401: ErrorResponseSchema,
    403: ErrorResponseSchema,
    404: ErrorResponseSchema,
  };
  const security = [{ bearerAuth: [] }];

  app.route({
    method: 'GET',
    url: BASE,
    preHandler,
    schema: {
      tags: ['Admin Applications'],
      summary: 'List applications, merging database and env sources (Admin + MFA)',
      response: { 401: ErrorResponseSchema, 403: ErrorResponseSchema },
      security,
    },
    handler: (request, reply) => controller.list(request, reply),
  });

  app.route({
    method: 'GET',
    url: `${BASE}/:applicationId`,
    preHandler,
    schema: {
      tags: ['Admin Applications'],
      summary: 'Get a persisted application with its ETag (Admin + MFA)',
      params: ApplicationIdParamsSchema,
      response: errors,
      security,
    },
    handler: (request, reply) => controller.get(request as never, reply),
  });

  app.route({
    method: 'POST',
    url: BASE,
    preHandler,
    config: MUTATION_RATE_LIMIT,
    validatorCompiler: strictBodyValidatorCompiler,
    schema: {
      tags: ['Admin Applications'],
      summary: 'Create an application (Admin + MFA)',
      body: CreateApplicationBodySchema,
      response: { ...errors, 409: ErrorResponseSchema },
      security,
    },
    handler: (request, reply) => controller.create(request as never, reply),
  });

  app.route({
    method: 'PATCH',
    url: `${BASE}/:applicationId`,
    preHandler,
    config: MUTATION_RATE_LIMIT,
    validatorCompiler: strictBodyValidatorCompiler,
    schema: {
      tags: ['Admin Applications'],
      summary: 'Update an application; requires If-Match (Admin + MFA)',
      params: ApplicationIdParamsSchema,
      body: UpdateApplicationBodySchema,
      response: { ...errors, 412: ErrorResponseSchema, 428: ErrorResponseSchema },
      security,
    },
    handler: (request, reply) => controller.update(request as never, reply),
  });

  app.route({
    method: 'GET',
    url: `${BASE}/:applicationId/history`,
    preHandler,
    schema: {
      tags: ['Admin Applications'],
      summary: 'Audit history of an application, newest first (Admin + MFA)',
      params: ApplicationIdParamsSchema,
      querystring: HistoryQuerySchema,
      response: errors,
      security,
    },
    handler: (request, reply) => controller.history(request as never, reply),
  });

  app.route({
    method: 'POST',
    url: `${BASE}/:applicationId/email-preview`,
    preHandler,
    config: MUTATION_RATE_LIMIT,
    validatorCompiler: strictBodyValidatorCompiler,
    schema: {
      tags: ['Admin Applications'],
      summary: 'Preview the account e-mail with an unsaved draft; writes nothing (Admin + MFA)',
      params: ApplicationIdParamsSchema,
      body: EmailPreviewBodySchema,
      response: { ...errors, 200: EmailPreviewResponseSchema },
      security,
    },
    handler: (request, reply) => controller.emailPreview(request as never, reply),
  });
}
