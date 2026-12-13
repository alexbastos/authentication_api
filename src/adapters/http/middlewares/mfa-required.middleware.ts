// ─── MFA-Required Middleware (admin routes) ───────────────────────────────

import type { FastifyRequest, FastifyReply } from 'fastify';

export function createMfaRequiredMiddleware(options: { required: boolean }) {
  return async function requireMfa(request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | undefined> {
    if (!options.required) return undefined;

    if (!request.user?.amr?.includes('mfa')) {
      return reply.status(403).send({
        statusCode: 403,
        error: 'Forbidden',
        code: 'MFA_REQUIRED',
        message: 'A session verified with multi-factor authentication is required',
      });
    }
    return undefined;
  };
}
