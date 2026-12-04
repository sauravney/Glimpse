import type { FastifyInstance } from 'fastify';
import { glimpseRequestSchema, LIMITS } from '@glimpse/shared';
import type { AppDeps } from '../app';
import { ProviderError } from '../ai/provider';
import { buildCacheKey } from '../lib/cacheKey';
import { openSse } from '../lib/sse';
import { requireAuth } from '../plugins/auth';
import { enforceRateLimit } from '../plugins/rateLimit';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export async function glimpseRoutes(app: FastifyInstance, deps: AppDeps) {
  const { config, provider, cache, limiter } = deps;

  app.post(
    '/v1/glimpse',
    {
      preHandler: requireAuth(deps.tokens),
      // base64 image + JSON envelope
      bodyLimit: LIMITS.maxImageBase64Chars + 256 * 1024,
    },
    async (request, reply) => {
      const userId = request.userId!;
      const body = glimpseRequestSchema.parse(request.body);
      const log = request.log.child({ userId, mode: body.mode, input: body.input.kind });
      const startedAt = performance.now();

      // 1. Burst protection — applies to every request, cached or not.
      await enforceRateLimit(limiter, reply, {
        key: `rl:user:min:${userId}`,
        limit: config.RATE_LIMIT_PER_MINUTE,
        windowMs: MINUTE,
      });
      await enforceRateLimit(limiter, reply, {
        key: `rl:ip:min:${request.ip}`,
        limit: config.IP_RATE_LIMIT_PER_MINUTE,
        windowMs: MINUTE,
      });

      // 2. Cache. A cache outage degrades to "miss" rather than failing the request.
      const cacheKey = buildCacheKey(body, provider.model);
      const cached = body.fresh
        ? null
        : await cache.get(cacheKey).catch((err: unknown) => {
            log.warn({ err }, 'cache read failed');
            return null;
          });

      if (cached) {
        const sse = openSse(reply);
        sse.send({ type: 'meta', requestId: request.id, cached: true, model: cached.model });
        sse.send({ type: 'delta', text: cached.text });
        sse.send({ type: 'done', stopReason: 'end_turn' });
        sse.end();
        log.info({ cached: true, ms: Math.round(performance.now() - startedAt) }, 'glimpse served');
        return reply;
      }

      // 3. Daily model-call quota — only charged when we actually call the model.
      await enforceRateLimit(
        limiter,
        reply,
        { key: `rl:user:day:${userId}`, limit: config.DAILY_MODEL_CALLS_PER_USER, windowMs: DAY },
        {
          code: 'quota_exceeded',
          message: "You've reached today's limit. It resets over the next 24 hours.",
        },
      );

      // 4. Stream from the model.
      const sse = openSse(reply);
      sse.send({ type: 'meta', requestId: request.id, cached: false, model: provider.model });

      let text = '';
      try {
        for await (const chunk of provider.stream(body, sse.signal)) {
          if (chunk.type === 'text') {
            text += chunk.text;
            sse.send({ type: 'delta', text: chunk.text });
            continue;
          }

          if (chunk.stopReason === 'refusal') {
            sse.send({
              type: 'error',
              code: 'refused',
              message: "Glimpse can't help with this content.",
            });
          } else {
            sse.send({ type: 'done', stopReason: chunk.stopReason, usage: chunk.usage });
          }

          // Only cache complete, successful answers.
          if (chunk.stopReason === 'end_turn' && text.trim()) {
            cache
              .set(
                cacheKey,
                { text, model: chunk.model, createdAt: Date.now() },
                config.CACHE_TTL_SECONDS,
              )
              .catch((err: unknown) => log.warn({ err }, 'cache write failed'));
          }

          log.info(
            {
              cached: false,
              model: chunk.model,
              stopReason: chunk.stopReason,
              ...chunk.usage,
              ms: Math.round(performance.now() - startedAt),
            },
            'glimpse served',
          );
        }

        if (sse.signal.aborted) log.info('client disconnected; upstream request aborted');
      } catch (err) {
        if (err instanceof ProviderError) {
          log.warn({ err }, 'provider error');
          sse.send({
            type: 'error',
            code: err.code,
            message: err.message,
            ...(err.retryAfterMs !== undefined && { retryAfterMs: err.retryAfterMs }),
          });
        } else {
          log.error({ err }, 'unexpected streaming error');
          sse.send({ type: 'error', code: 'internal', message: 'Something went wrong.' });
        }
      } finally {
        sse.end();
      }
      return reply;
    },
  );
}
