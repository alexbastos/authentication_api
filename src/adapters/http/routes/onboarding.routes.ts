// ─── Onboarding Routes ────────────────────────────────────────────────────

import type { FastifyInstance, FastifyRequest, FastifyReply, preHandlerHookHandler } from 'fastify';
import { strictBodyValidatorCompiler } from '../strict-validator.js';
import type { OnboardingController } from '../controllers/onboarding.controller.js';
import {
  OnboardingBodySchema,
  OnboardingResponseSchema,
  OnboardingErrorResponseSchema,
} from '../schemas/onboarding.schema.js';

export function registerOnboardingRoutes(
  app: FastifyInstance,
  controller: OnboardingController,
  authMiddleware: preHandlerHookHandler,
) {
  // ─── POST /authentication_api/api/v1/onboarding ───────────────────────
  app.route({
    method: 'POST',
    url: '/authentication_api/api/v1/onboarding',
    preHandler: [authMiddleware],
    validatorCompiler: strictBodyValidatorCompiler,
    schema: {
      tags: ['Onboarding'],
      summary: 'Complete account onboarding',
      description: 'Completes the one-time onboarding of the authenticated user: creates the personal or business organization, records terms/privacy/marketing consents (document versions are set by the server) and marks onboarding as completed. Requires a verified e-mail. Returns 409 if onboarding was already completed.',
      body: OnboardingBodySchema,
      response: {
        201: OnboardingResponseSchema,
        400: OnboardingErrorResponseSchema(400, ['VALIDATION_ERROR'], 'Invalid onboarding payload'),
        401: OnboardingErrorResponseSchema(401, ['MISSING_TOKEN', 'INVALID_TOKEN', 'TOKEN_REVOKED', 'USER_INACTIVE', 'SESSION_REVOKED'], 'Missing or invalid access token'),
        403: OnboardingErrorResponseSchema(403, ['EMAIL_NOT_VERIFIED'], 'E-mail address has not been verified'),
        409: OnboardingErrorResponseSchema(409, ['ONBOARDING_ALREADY_COMPLETED'], 'Onboarding was already completed'),
        503: OnboardingErrorResponseSchema(503, ['ONBOARDING_PAUSED'], 'Onboarding is temporarily paused'),
      },
      security: [{ bearerAuth: [] }],
    },
    handler: (request: FastifyRequest, reply: FastifyReply) => controller.complete(request as any, reply),
  });
}
