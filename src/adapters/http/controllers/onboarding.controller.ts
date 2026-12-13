// ─── Onboarding Controller ────────────────────────────────────────────────
// Thin adapter layer: receives HTTP, calls use case, formats response

import type { FastifyRequest, FastifyReply } from 'fastify';
import type { CompleteOnboardingUseCase } from '../../../application/use-cases/onboarding/complete-onboarding.use-case.js';
import type { OnboardingBody } from '../schemas/onboarding.schema.js';
import { resolveClientContext } from '../client-context.js';

export class OnboardingController {
  constructor(private readonly completeOnboardingUC: CompleteOnboardingUseCase) {}

  async complete(request: FastifyRequest<{ Body: OnboardingBody }>, reply: FastifyReply) {
    const { ipAddress, userAgent } = resolveClientContext(request);
    const result = await this.completeOnboardingUC.execute({
      ...request.body,
      // userId only from the verified access token; body schema forbids extra fields.
      userId: request.user!.sub,
      ipAddress,
      userAgent: userAgent ?? null,
    });

    return reply.status(201).send(result);
  }
}
