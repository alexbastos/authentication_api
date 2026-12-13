// ─── MFA-Required Middleware (admin routes) ───────────────────────────────

import type { FastifyRequest, FastifyReply } from 'fastify';

export function createMfaRequiredMiddleware(options: { required: boolean }) {
  return async function requireMfa(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    if (!options.required) return;

    if (!request.user?.amr?.includes('mfa')) {
      reply.status(403).send({
        statusCode: 403,
        error: 'Forbidden',
        code: 'MFA_REQUIRED',
        message: 'A session verified with multi-factor authentication is required',
      });
    }
  };
}
