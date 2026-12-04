import type { FastifyInstance } from 'fastify';
import { anonymousAuthSchema, type AuthResponse } from '@glimpse/shared';
import type { AppDeps } from '../app';
import { enforceRateLimit } from '../plugins/rateLimit';

export async function authRoutes(app: FastifyInstance, deps: AppDeps) {
  app.post('/v1/auth/anonymous', async (request, reply) => {
    // Cap token minting per IP so rotating install ids can't sidestep per-user limits.
    await enforceRateLimit(deps.limiter, reply, {
      key: `rl:ip:token:${request.ip}`,
      limit: deps.config.TOKEN_ISSUE_PER_IP_PER_HOUR,
      windowMs: 3600_000,
    });

    const { installId } = anonymousAuthSchema.parse(request.body);
    const issued: AuthResponse = await deps.tokens.issueAnonymous(installId);
    return reply.code(201).send(issued);
  });
}
