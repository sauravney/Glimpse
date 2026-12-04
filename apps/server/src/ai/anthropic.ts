import Anthropic from '@anthropic-ai/sdk';
import type { ParsedGlimpseRequest } from '@glimpse/shared';
import { buildUserPrompt, SYSTEM_PROMPT } from './prompts';
import { ProviderError, type AiProvider, type ProviderChunk, type StopReason } from './provider';

export interface AnthropicProviderOptions {
  model: string;
  effort: 'low' | 'medium' | 'high';
  maxOutputTokens: number;
  /** Injected for tests; defaults to a client that reads credentials from the environment. */
  client?: Anthropic;
}

function mapStopReason(reason: Anthropic.Beta.BetaStopReason | null): StopReason {
  if (reason === 'end_turn' || reason === 'max_tokens' || reason === 'refusal') return reason;
  return 'other';
}

function buildContent(req: ParsedGlimpseRequest): Anthropic.Beta.BetaContentBlockParam[] {
  const blocks: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (req.input.kind === 'image') {
    blocks.push({
      type: 'image',
      source: { type: 'base64', media_type: req.input.mediaType, data: req.input.data },
    });
  }
  blocks.push({ type: 'text', text: buildUserPrompt(req) });
  return blocks;
}

export function createAnthropicProvider(opts: AnthropicProviderOptions): AiProvider {
  // The SDK already retries 408/409/429/5xx with backoff; keep the budget small
  // because a user is waiting on the other end.
  const client = opts.client ?? new Anthropic({ maxRetries: 2, timeout: 60_000 });

  return {
    model: opts.model,

    async *stream(req, signal) {
      let stream;
      try {
        stream = client.beta.messages.stream(
          {
            model: opts.model,
            max_tokens: opts.maxOutputTokens,
            output_config: { effort: opts.effort },
            // On a safety-classifier decline, the API transparently re-runs the
            // request on a suitable fallback model inside the same stream.
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: 'default',
            system: SYSTEM_PROMPT,
            messages: [{ role: 'user', content: buildContent(req) }],
          },
          { signal },
        );

        for await (const event of stream) {
          if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
            yield { type: 'text', text: event.delta.text } satisfies ProviderChunk;
          }
        }

        const final = await stream.finalMessage();
        yield {
          type: 'done',
          stopReason: mapStopReason(final.stop_reason),
          model: final.model,
          usage: {
            inputTokens:
              final.usage.input_tokens +
              (final.usage.cache_read_input_tokens ?? 0) +
              (final.usage.cache_creation_input_tokens ?? 0),
            outputTokens: final.usage.output_tokens,
          },
        } satisfies ProviderChunk;
      } catch (err) {
        if (signal.aborted || err instanceof Anthropic.APIUserAbortError) return;
        throw toProviderError(err);
      }
    },
  };
}

function toProviderError(err: unknown): Error {
  if (err instanceof Anthropic.RateLimitError) {
    const retryAfter = Number(err.headers?.get('retry-after'));
    return new ProviderError(
      'upstream_busy',
      'The AI service is busy. Please try again shortly.',
      Number.isFinite(retryAfter) ? retryAfter * 1000 : 5_000,
    );
  }
  if (err instanceof Anthropic.BadRequestError) {
    // Usually an unreadable/oversized image. Safe to surface a generic message.
    return new ProviderError('bad_request', 'The AI service could not process this content.');
  }
  if (err instanceof Anthropic.InternalServerError) {
    return new ProviderError('upstream_busy', 'The AI service is temporarily unavailable.', 5_000);
  }
  if (err instanceof Anthropic.APIError || err instanceof Anthropic.APIConnectionError) {
    return new ProviderError('upstream_error', 'The AI service returned an error.');
  }
  return err instanceof Error ? err : new Error(String(err));
}
