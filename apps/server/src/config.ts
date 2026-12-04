import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1')
  .default(false);

const csv = z
  .string()
  .default('')
  .transform((v) =>
    v
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(8787),
    HOST: z.string().default('0.0.0.0'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    TRUST_PROXY: bool,
    ALLOWED_ORIGINS: csv,

    REDIS_URL: z.string().optional(),
    AUTH_SECRET: z.string().min(32, 'AUTH_SECRET must be at least 32 characters'),
    TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),

    AI_MODEL: z.string().default('claude-opus-5-5'),
    AI_EFFORT: z.enum(['low', 'medium', 'high']).default('low'),
    AI_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(256).max(64_000).default(4096),

    CACHE_TTL_SECONDS: z.coerce
      .number()
      .int()
      .positive()
      .default(7 * 24 * 3600),
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(20),
    IP_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(60),
    DAILY_MODEL_CALLS_PER_USER: z.coerce.number().int().positive().default(150),
    TOKEN_ISSUE_PER_IP_PER_HOUR: z.coerce.number().int().positive().default(10),
  })
  .refine((env) => env.NODE_ENV !== 'production' || !!env.REDIS_URL, {
    message: 'REDIS_URL is required in production',
    path: ['REDIS_URL'],
  });

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${issues.join('\n')}`);
  }
  return parsed.data;
}
