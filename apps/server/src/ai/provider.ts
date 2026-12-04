import type { ErrorCode, ParsedGlimpseRequest } from '@glimpse/shared';

export type StopReason = 'end_turn' | 'max_tokens' | 'refusal' | 'other';

export type ProviderChunk =
  | { type: 'text'; text: string }
  | {
      type: 'done';
      stopReason: StopReason;
      model: string;
      usage: { inputTokens: number; outputTokens: number };
    };

/** Error raised by a provider, already mapped to an API error code. */
export class ProviderError extends Error {
  constructor(
    readonly code: Extract<ErrorCode, 'upstream_busy' | 'upstream_error' | 'bad_request'>,
    message: string,
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }
}

/** Abstraction over the LLM so routes are testable and the vendor is swappable. */
export interface AiProvider {
  readonly model: string;
  stream(req: ParsedGlimpseRequest, signal: AbortSignal): AsyncIterable<ProviderChunk>;
}
