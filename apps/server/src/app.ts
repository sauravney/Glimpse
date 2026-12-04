import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyServerOptions } from 'fastify';
import cors from '@fastify/cors';
import { ZodError } from 'zod';
import type { ApiErrorBody } from '@glimpse/shared';
import type { Config } from './config';
import type { AiProvider } from './ai/provider';
import type { ResponseCache } from './lib/cache';
import type { RateLimiter } from './lib/rateLimiter';
import type { TokenService } from './lib/auth';
import { HttpError } from './lib/errors';
import { healthRoutes } from './routes/health';
import { authRoutes } from './routes/auth';
import { glimpseRoutes } from './routes/glimpse';

export interface AppDeps {
  config: Config;
  provider: AiProvider;
  cache: ResponseCache;
  limiter: RateLimiter;
  tokens: TokenService;
  readiness: () => Promise<boolean>;
}

const EXTENSION_ORIGIN = /^chrome-extension:\/\/[a-p]{32}$/;

function isClientError(err: unknown): err is { statusCode: number; message: string } {
  if (typeof err !== 'object' || err === null) return false;
  const { statusCode, message } = err as { statusCode?: unknown; message?: unknown };
  return (
    typeof statusCode === 'number' &&
    statusCode >= 400 &&
    statusCode < 500 &&
    typeof message === 'string'
  );
}

export async function buildApp(deps: AppDeps, logger: FastifyServerOptions['logger'] = false) {
  const app = Fastify({
    logger,
    trustProxy: deps.config.TRUST_PROXY,
    genReqId: (req) => {
      const incoming = req.headers['x-request-id'];
      return typeof incoming === 'string' && /^[\w-]{8,64}$/.test(incoming)
        ? incoming
        : randomUUID();
    },
  });

  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id);
    reply.header('x-content-type-options', 'nosniff');
  });

  await app.register(cors, {
    origin: (origin, cb) => {
      // No Origin header: server-to-server, curl, health checks.
      if (!origin) return cb(null, true);
      const allowed = deps.config.ALLOWED_ORIGINS.length
        ? deps.config.ALLOWED_ORIGINS.includes(origin)
        : EXTENSION_ORIGIN.test(origin);
      cb(null, allowed);
    },
    methods: ['GET', 'POST'],
    allowedHeaders: ['content-type', 'authorization', 'x-request-id'],
    exposedHeaders: ['x-request-id', 'x-ratelimit-limit', 'x-ratelimit-remaining', 'retry-after'],
    maxAge: 600,
  });

  app.setErrorHandler((error, request, reply) => {
    let status = 500;
    let body: ApiErrorBody = { error: { code: 'internal', message: 'Something went wrong.' } };

    if (error instanceof HttpError) {
      status = error.statusCode;
      body = error.toBody();
    } else if (error instanceof ZodError) {
      status = 400;
      const first = error.issues[0];
      body = {
        error: {
          code: 'bad_request',
          message: first
            ? `${first.path.join('.') || 'body'}: ${first.message}`
            : 'Invalid request',
        },
      };
    } else if (isClientError(error)) {
      // Fastify-level client errors: bad JSON, payload too large, unsupported media type.
      status = error.statusCode;
      body = { error: { code: 'bad_request', message: error.message } };
    }

    if (status >= 500) request.log.error({ err: error }, 'request failed');
    else request.log.info({ status, code: body.error.code }, 'request rejected');
    return reply.code(status).send(body);
  });

  app.setNotFoundHandler((_request, reply) =>
    reply.code(404).send({ error: { code: 'bad_request', message: 'Not found' } }),
  );

  await app.register(healthRoutes, { readiness: deps.readiness });
  await app.register(authRoutes, deps);
  await app.register(glimpseRoutes, deps);

  return app;
}
