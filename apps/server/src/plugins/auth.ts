import type { FastifyRequest } from 'fastify';
import { HttpError } from '../lib/errors';
import type { TokenService } from '../lib/auth';

declare module 'fastify' {
  interface FastifyRequest {
    userId?: string;
  }
}

/** preHandler factory: requires a valid `Authorization: Bearer <token>` header. */
export function requireAuth(tokens: TokenService) {
  return async (request: FastifyRequest) => {
    const header = request.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : undefined;
    const identity = token ? await tokens.verify(token) : null;
    if (!identity) throw new HttpError(401, 'unauthorized', 'Missing or invalid session token.');
    request.userId = identity.userId;
  };
}
