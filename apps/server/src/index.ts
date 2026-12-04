import { Redis } from 'ioredis';
import { loadConfig } from './config';
import { buildApp, type AppDeps } from './app';
import { createAnthropicProvider } from './ai/anthropic';
import { createTokenService } from './lib/auth';
import { MemoryResponseCache, RedisResponseCache } from './lib/cache';
import { MemoryRateLimiter, RedisRateLimiter } from './lib/rateLimiter';

async function main() {
  const config = loadConfig();

  const logger =
    config.NODE_ENV === 'development'
      ? { level: config.LOG_LEVEL, transport: { target: 'pino-pretty' } }
      : {
          level: config.LOG_LEVEL,
          redact: ['req.headers.authorization', 'req.headers.cookie'],
        };

  let redis: Redis | undefined;
  let cache: AppDeps['cache'];
  let limiter: AppDeps['limiter'];

  if (config.REDIS_URL) {
    redis = new Redis(config.REDIS_URL, {
      maxRetriesPerRequest: 2,
      enableOfflineQueue: false,
      lazyConnect: true,
    });
    await redis.connect();
    cache = new RedisResponseCache(redis);
    limiter = new RedisRateLimiter(redis);
  } else {
    cache = new MemoryResponseCache();
    limiter = new MemoryRateLimiter();
  }

  const app = await buildApp(
    {
      config,
      cache,
      limiter,
      provider: createAnthropicProvider({
        model: config.AI_MODEL,
        effort: config.AI_EFFORT,
        maxOutputTokens: config.AI_MAX_OUTPUT_TOKENS,
      }),
      tokens: createTokenService(config.AUTH_SECRET, config.TOKEN_TTL_DAYS),
      readiness: async () => !redis || (await redis.ping()) === 'PONG',
    },
    logger,
  );

  redis?.on('error', (err) => app.log.error({ err }, 'redis error'));
  if (!redis) app.log.warn('REDIS_URL not set — using in-memory cache and rate limits (dev only)');

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ signal }, 'shutting down');
    // Stop accepting connections and let in-flight streams finish (bounded).
    const force = setTimeout(() => process.exit(1), 25_000);
    force.unref();
    try {
      await app.close();
      await redis?.quit();
      process.exit(0);
    } catch (err) {
      app.log.error({ err }, 'error during shutdown');
      process.exit(1);
    }
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({ port: config.PORT, host: config.HOST });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
