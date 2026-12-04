import { createSseParser, type GlimpseEvent, type ParsedGlimpseRequest } from '@glimpse/shared';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import type { AiProvider, ProviderChunk } from '../src/ai/provider';
import { createTokenService } from '../src/lib/auth';
import { MemoryResponseCache } from '../src/lib/cache';
import { MemoryRateLimiter } from '../src/lib/rateLimiter';

export class FakeProvider implements AiProvider {
  readonly model = 'fake-model';
  calls: ParsedGlimpseRequest[] = [];
  script: ProviderChunk[] | (() => AsyncIterable<ProviderChunk>) = [
    { type: 'text', text: 'Hello ' },
    { type: 'text', text: 'world' },
    {
      type: 'done',
      stopReason: 'end_turn',
      model: 'fake-model',
      usage: { inputTokens: 10, outputTokens: 2 },
    },
  ];

  async *stream(req: ParsedGlimpseRequest): AsyncIterable<ProviderChunk> {
    this.calls.push(req);
    if (typeof this.script === 'function') {
      yield* this.script();
      return;
    }
    for (const chunk of this.script) yield chunk;
  }
}

export async function makeTestApp(env: Record<string, string> = {}) {
  const config = loadConfig({
    NODE_ENV: 'test',
    AUTH_SECRET: 'x'.repeat(40),
    ...env,
  });
  const provider = new FakeProvider();
  const cache = new MemoryResponseCache();
  const limiter = new MemoryRateLimiter();
  const tokens = createTokenService(config.AUTH_SECRET, 1);
  const app = await buildApp({
    config,
    provider,
    cache,
    limiter,
    tokens,
    readiness: async () => true,
  });
  const { token } = await tokens.issueAnonymous(crypto.randomUUID());
  return { app, provider, cache, token, tokens };
}

export function parseSse(payload: string): GlimpseEvent[] {
  const events: GlimpseEvent[] = [];
  const parser = createSseParser((e) => events.push(e));
  parser.push(payload);
  parser.end();
  return events;
}
