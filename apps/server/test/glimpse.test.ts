import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { ProviderError } from '../src/ai/provider';
import { makeTestApp, parseSse } from './helpers';

const textRequest = { mode: 'explain', input: { kind: 'text', text: 'Photosynthesis' } };

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

function post(a: FastifyInstance, token: string | null, payload: unknown) {
  return a.inject({
    method: 'POST',
    url: '/v1/glimpse',
    headers: token ? { authorization: `Bearer ${token}` } : {},
    payload: payload as object,
  });
}

describe('POST /v1/glimpse', () => {
  it('rejects requests without a valid token', async () => {
    const ctx = await makeTestApp();
    app = ctx.app;
    const res = await post(app, null, textRequest);
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('unauthorized');

    const bad = await post(app, 'not-a-jwt', textRequest);
    expect(bad.statusCode).toBe(401);
  });

  it('validates the request body', async () => {
    const ctx = await makeTestApp();
    app = ctx.app;
    const res = await post(app, ctx.token, {
      mode: 'explain',
      input: { kind: 'text', text: '   ' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('bad_request');

    const badMode = await post(app, ctx.token, { ...textRequest, mode: 'rap' });
    expect(badMode.statusCode).toBe(400);
  });

  it('streams model output as SSE, then serves the repeat from cache', async () => {
    const ctx = await makeTestApp();
    app = ctx.app;

    const first = await post(app, ctx.token, textRequest);
    expect(first.statusCode).toBe(200);
    expect(first.headers['content-type']).toContain('text/event-stream');
    const events = parseSse(first.payload);
    expect(events[0]).toMatchObject({ type: 'meta', cached: false });
    expect(
      events.filter((e) => e.type === 'delta').map((e) => e.type === 'delta' && e.text),
    ).toEqual(['Hello ', 'world']);
    expect(events.at(-1)).toMatchObject({ type: 'done', stopReason: 'end_turn' });

    // Whitespace differences still hit the cache.
    const second = await post(app, ctx.token, {
      ...textRequest,
      input: { kind: 'text', text: '  Photosynthesis \n' },
    });
    const cachedEvents = parseSse(second.payload);
    expect(cachedEvents[0]).toMatchObject({ type: 'meta', cached: true });
    expect(cachedEvents[1]).toEqual({ type: 'delta', text: 'Hello world' });
    expect(ctx.provider.calls).toHaveLength(1);
  });

  it('bypasses the cache when fresh=true', async () => {
    const ctx = await makeTestApp();
    app = ctx.app;
    await post(app, ctx.token, textRequest);
    await post(app, ctx.token, { ...textRequest, fresh: true });
    expect(ctx.provider.calls).toHaveLength(2);
  });

  it('does not cache refused or truncated answers', async () => {
    const ctx = await makeTestApp();
    app = ctx.app;
    ctx.provider.script = [
      { type: 'text', text: 'partial' },
      {
        type: 'done',
        stopReason: 'refusal',
        model: 'fake-model',
        usage: { inputTokens: 1, outputTokens: 1 },
      },
    ];
    const res = await post(app, ctx.token, textRequest);
    expect(parseSse(res.payload).at(-1)).toMatchObject({ type: 'error', code: 'refused' });

    await post(app, ctx.token, textRequest);
    expect(ctx.provider.calls).toHaveLength(2);
  });

  it('surfaces provider errors as SSE error events', async () => {
    const ctx = await makeTestApp();
    app = ctx.app;
    ctx.provider.script = async function* () {
      yield { type: 'text' as const, text: 'x' };
      throw new ProviderError('upstream_busy', 'busy', 5000);
    };
    const res = await post(app, ctx.token, textRequest);
    expect(parseSse(res.payload).at(-1)).toEqual({
      type: 'error',
      code: 'upstream_busy',
      message: 'busy',
      retryAfterMs: 5000,
    });
  });

  it('enforces the per-minute rate limit with Retry-After', async () => {
    const ctx = await makeTestApp({ RATE_LIMIT_PER_MINUTE: '2' });
    app = ctx.app;
    expect((await post(app, ctx.token, textRequest)).statusCode).toBe(200);
    expect((await post(app, ctx.token, textRequest)).statusCode).toBe(200);
    const limited = await post(app, ctx.token, textRequest);
    expect(limited.statusCode).toBe(429);
    expect(limited.json().error.code).toBe('rate_limited');
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('charges the daily quota only on cache misses', async () => {
    const ctx = await makeTestApp({ DAILY_MODEL_CALLS_PER_USER: '1' });
    app = ctx.app;
    expect((await post(app, ctx.token, textRequest)).statusCode).toBe(200);
    // Cache hit: allowed even though the daily quota is used up.
    expect((await post(app, ctx.token, textRequest)).statusCode).toBe(200);
    const miss = await post(app, ctx.token, { ...textRequest, mode: 'simplify' });
    expect(miss.statusCode).toBe(429);
    expect(miss.json().error.code).toBe('quota_exceeded');
  });

  it('accepts snipped images', async () => {
    const ctx = await makeTestApp();
    app = ctx.app;
    const res = await post(app, ctx.token, {
      mode: 'explain',
      input: { kind: 'image', mediaType: 'image/jpeg', data: 'aGVsbG8=' },
    });
    expect(res.statusCode).toBe(200);
    expect(ctx.provider.calls[0]?.input.kind).toBe('image');
  });
});

describe('auth + health', () => {
  it('issues anonymous tokens that authenticate', async () => {
    const ctx = await makeTestApp();
    app = ctx.app;
    const res = await app.inject({
      method: 'POST',
      url: '/v1/auth/anonymous',
      payload: { installId: crypto.randomUUID() },
    });
    expect(res.statusCode).toBe(201);
    const { token, expiresAt } = res.json();
    expect(expiresAt).toBeGreaterThan(Date.now());
    expect((await post(app, token, textRequest)).statusCode).toBe(200);
  });

  it('rejects malformed install ids', async () => {
    const ctx = await makeTestApp();
    app = ctx.app;
    const res = await app.inject({
      method: 'POST',
      url: '/v1/auth/anonymous',
      payload: { installId: 'abc' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('only allows extension origins by default', async () => {
    const ctx = await makeTestApp();
    app = ctx.app;
    const ok = await app.inject({
      method: 'GET',
      url: '/healthz',
      headers: { origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop' },
    });
    expect(ok.headers['access-control-allow-origin']).toBe(
      'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
    );
    const evil = await app.inject({
      method: 'GET',
      url: '/healthz',
      headers: { origin: 'https://evil.example' },
    });
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();
  });
});
