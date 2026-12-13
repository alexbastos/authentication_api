// ─── Client App Routes ────────────────────────────────────────────────────

import type { FastifyInstance, FastifyRequest, FastifyReply, preHandlerHookHandler } from 'fastify';
import type { ClientAppController } from '../controllers/client-app.controller.js';
import {
  RegisterClientAppBodySchema,
  ClientAppResponseSchema,
  ClientAppListResponseSchema,
  ClientAppDetailResponseSchema,
  ClientAppHistoryQuerySchema,
  ClientAppIdParamsSchema,
  UpdateClientAppBodySchema,
} from '../schemas/client-app.schema.js';
import { ErrorResponseSchema } from '../schemas/auth.schema.js';
import { Role } from '../../../domain/entities/role.entity.js';
import { strictBodyValidatorCompiler } from '../strict-validator.js';
import { createRoleMiddleware } from '../middlewares/role.middleware.js';

export function registerClientAppRoutes(
  app: FastifyInstance,
  controller: ClientAppController,
  authMiddleware: preHandlerHookHandler,
  mfaRequiredMiddleware: preHandlerHookHandler,
) {
  // ─── POST /authentication_api/api/v1/client-apps ───────────────────────────────────────
  app.route({
    method: 'POST',
    url: '/authentication_api/api/v1/client-apps',
    preHandler: [authMiddleware, createRoleMiddleware(Role.ADMIN), mfaRequiredMiddleware],
    schema: {
      tags: ['Client Apps'],
      summary: 'Register a new client application (Admin only)',
      description: 'Registers a third-party application that can use this IdP. Returns clientId and clientSecret (secret shown only once).',
      body: RegisterClientAppBodySchema,
      response: {
        201: ClientAppResponseSchema,
        401: ErrorResponseSchema,
        403: ErrorResponseSchema,
      },
      security: [{ bearerAuth: [] }],
    },
    handler: (request: FastifyRequest, reply: FastifyReply) => controller.register(request as any, reply),
  });

  // ─── GET /authentication_api/api/v1/client-apps ────────────────────────────────────────
  app.route({
    method: 'GET',
    url: '/authentication_api/api/v1/client-apps',
    preHandler: [authMiddleware, createRoleMiddleware(Role.ADMIN), mfaRequiredMiddleware],
    schema: {
      tags: ['Client Apps'],
      summary: 'List all client applications (Admin only)',
      description: 'Returns all registered client applications. Client secrets are not included.',
      response: {
        200: ClientAppListResponseSchema,
        401: ErrorResponseSchema,
        403: ErrorResponseSchema,
      },
      security: [{ bearerAuth: [] }],
    },
    handler: (request: FastifyRequest, reply: FastifyReply) => controller.list(request, reply),
  });

  const preHandler = [authMiddleware, createRoleMiddleware(Role.ADMIN), mfaRequiredMiddleware];
  const errors = { 400: ErrorResponseSchema, 401: ErrorResponseSchema, 403: ErrorResponseSchema, 404: ErrorResponseSchema };
  const security = [{ bearerAuth: [] }];
  const BASE = '/authentication_api/api/v1/client-apps/:id';

  app.route({
    method: 'GET',
    url: BASE,
    preHandler,
    schema: {
      tags: ['Client Apps'],
      summary: 'Get a client application with its ETag (Admin + MFA); never returns the secret',
      params: ClientAppIdParamsSchema,
      response: { ...errors, 200: ClientAppDetailResponseSchema },
      security,
    },
    handler: (request: FastifyRequest, reply: FastifyReply) => controller.get(request as never, reply),
  });

  app.route({
    method: 'PATCH',
    url: BASE,
    preHandler,
    config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
    validatorCompiler: strictBodyValidatorCompiler,
    schema: {
      tags: ['Client Apps'],
      summary: 'Update name, redirect URLs or scopes; requires If-Match (Admin + MFA)',
      params: ClientAppIdParamsSchema,
      body: UpdateClientAppBodySchema,
      response: { ...errors, 200: ClientAppDetailResponseSchema, 412: ErrorResponseSchema, 428: ErrorResponseSchema },
      security,
    },
    handler: (request: FastifyRequest, reply: FastifyReply) => controller.update(request as never, reply),
  });

  app.route({
    method: 'GET',
    url: `${BASE}/history`,
    preHandler,
    schema: {
      tags: ['Client Apps'],
      summary: 'Audit history of a client application, newest first (Admin + MFA)',
      params: ClientAppIdParamsSchema,
      querystring: ClientAppHistoryQuerySchema,
      response: errors,
      security,
    },
    handler: (request: FastifyRequest, reply: FastifyReply) => controller.history(request as never, reply),
  });
}
