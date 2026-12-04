import type { FastifyReply } from 'fastify';
import { HttpError } from '../lib/errors';
import type { RateLimiter, RateLimitRule } from '../lib/rateLimiter';

/**
 * Consume one hit for `rule`. Sets standard rate-limit headers on the reply and
 * throws a 429 when the limit is exhausted.
 */
export async function enforceRateLimit(
  limiter: RateLimiter,
  reply: FastifyReply,
  rule: RateLimitRule,
  opts: { code?: 'rate_limited' | 'quota_exceeded'; message?: string } = {},
): Promise<void> {
  const result = await limiter.consume(rule);
  reply.header('x-ratelimit-limit', result.limit);
  reply.header('x-ratelimit-remaining', result.remaining);
  if (!result.allowed) {
    reply.header('retry-after', Math.ceil(result.retryAfterMs / 1000));
    throw new HttpError(
      429,
      opts.code ?? 'rate_limited',
      opts.message ?? 'Too many requests. Please slow down.',
      result.retryAfterMs,
    );
  }
}
