import { createHash } from 'node:crypto';
import { CONTEXT_SENSITIVE_MODES, type ParsedGlimpseRequest } from '@glimpse/shared';
import { PROMPT_VERSION } from '../ai/prompts';

/** Collapse insignificant whitespace so trivially different selections share a cache entry. */
export function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Deterministic cache key. Everything that changes the model's answer must be in
 * here: prompt version, model, mode, target language (translate only), page
 * context (context-sensitive modes only), and the content itself.
 */
export function buildCacheKey(req: ParsedGlimpseRequest, model: string): string {
  const parts: string[] = [`v${PROMPT_VERSION}`, model, req.mode];
  if (req.mode === 'translate') parts.push(req.targetLanguage);
  if (CONTEXT_SENSITIVE_MODES.has(req.mode)) {
    parts.push(req.context?.pageHost ?? '', normalizeText(req.context?.pageTitle ?? ''));
  }
  if (req.input.kind === 'text') {
    parts.push('t', normalizeText(req.input.text));
  } else {
    parts.push('i', req.input.mediaType, req.input.data);
  }
  const digest = createHash('sha256').update(parts.join('\u0000')).digest('hex');
  return `glimpse:answer:${digest}`;
}
