import { describe, expect, it } from 'vitest';
import { glimpseRequestSchema } from '@glimpse/shared';
import { buildCacheKey } from '../src/lib/cacheKey';
import { MemoryRateLimiter } from '../src/lib/rateLimiter';
import { buildUserPrompt } from '../src/ai/prompts';

const parse = (v: unknown) => glimpseRequestSchema.parse(v);

describe('buildCacheKey', () => {
  const base = { mode: 'explain', input: { kind: 'text', text: 'Hello  world' } };

  it('is stable across whitespace differences', () => {
    expect(buildCacheKey(parse(base), 'm')).toBe(
      buildCacheKey(parse({ ...base, input: { kind: 'text', text: ' Hello\nworld ' } }), 'm'),
    );
  });

  it('varies by model, mode and target language', () => {
    const k = buildCacheKey(parse(base), 'm');
    expect(buildCacheKey(parse(base), 'other')).not.toBe(k);
    expect(buildCacheKey(parse({ ...base, mode: 'simplify' }), 'm')).not.toBe(k);
    const tr = (lang: string) =>
      buildCacheKey(parse({ ...base, mode: 'translate', targetLanguage: lang }), 'm');
    expect(tr('Hindi')).not.toBe(tr('French'));
  });

  it('ignores page context for context-free modes', () => {
    const ctx = { pageTitle: 'A', pageHost: 'a.com' };
    const simplify = { ...base, mode: 'simplify' };
    expect(buildCacheKey(parse({ ...simplify, context: ctx }), 'm')).toBe(
      buildCacheKey(parse(simplify), 'm'),
    );
    expect(buildCacheKey(parse({ ...base, context: ctx }), 'm')).not.toBe(
      buildCacheKey(parse(base), 'm'),
    );
  });
});

describe('MemoryRateLimiter', () => {
  it('implements a sliding window', async () => {
    let now = 0;
    const limiter = new MemoryRateLimiter(() => now);
    const rule = { key: 'k', limit: 2, windowMs: 1000 };
    expect((await limiter.consume(rule)).allowed).toBe(true);
    now = 500;
    expect((await limiter.consume(rule)).allowed).toBe(true);
    now = 900;
    const blocked = await limiter.consume(rule);
    expect(blocked).toMatchObject({ allowed: false, retryAfterMs: 100 });
    now = 1001; // first hit slid out
    expect((await limiter.consume(rule)).allowed).toBe(true);
  });
});

describe('buildUserPrompt', () => {
  it('wraps untrusted text and includes context only for context-sensitive modes', () => {
    const ctx = { pageTitle: 'Biology 101', pageHost: 'edu.example' };
    const explain = buildUserPrompt(
      parse({ mode: 'explain', input: { kind: 'text', text: 'ATP' }, context: ctx }),
    );
    expect(explain).toContain('<content>\nATP\n</content>');
    expect(explain).toContain('Biology 101');

    const translate = buildUserPrompt(
      parse({
        mode: 'translate',
        targetLanguage: 'Hindi',
        input: { kind: 'text', text: 'Hi' },
        context: ctx,
      }),
    );
    expect(translate).toContain('Hindi');
    expect(translate).not.toContain('Biology 101');
  });
});
