import { z } from 'zod';
import { LANGUAGES, MODES } from './modes';

export const LIMITS = {
  /** Max characters of selected text accepted by the API. */
  maxTextChars: 20_000,
  /** Max base64 length of a snipped image (~3.75 MB decoded). */
  maxImageBase64Chars: 5_000_000,
  maxPageTitleChars: 300,
} as const;

export const IMAGE_MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

const textInput = z.object({
  kind: z.literal('text'),
  text: z.string().trim().min(1, 'Selection is empty').max(LIMITS.maxTextChars),
});

const imageInput = z.object({
  kind: z.literal('image'),
  mediaType: z.enum(IMAGE_MEDIA_TYPES),
  data: z
    .string()
    .min(1)
    .max(LIMITS.maxImageBase64Chars)
    .regex(/^[A-Za-z0-9+/]+=*$/, 'Image must be base64 without a data: prefix'),
});

export const glimpseInputSchema = z.discriminatedUnion('kind', [textInput, imageInput]);
export type GlimpseInput = z.infer<typeof glimpseInputSchema>;

export const glimpseRequestSchema = z.object({
  mode: z.enum(MODES),
  input: glimpseInputSchema,
  targetLanguage: z.enum(LANGUAGES).default('English'),
  context: z
    .object({
      pageTitle: z.string().max(LIMITS.maxPageTitleChars).optional(),
      pageHost: z.string().max(253).optional(),
    })
    .optional(),
  /** Skip the response cache (used by "Regenerate"). Still rate limited. */
  fresh: z.boolean().optional(),
});
export type GlimpseRequest = z.input<typeof glimpseRequestSchema>;
export type ParsedGlimpseRequest = z.output<typeof glimpseRequestSchema>;

export const anonymousAuthSchema = z.object({
  installId: z.uuid(),
});

export interface AuthResponse {
  token: string;
  expiresAt: number; // epoch ms
}

export const ERROR_CODES = [
  'bad_request',
  'unauthorized',
  'rate_limited',
  'quota_exceeded',
  'upstream_busy',
  'upstream_error',
  'refused',
  'internal',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ApiErrorBody {
  error: { code: ErrorCode; message: string; retryAfterMs?: number };
}

/** Server-sent events emitted by POST /v1/glimpse. */
export type GlimpseEvent =
  | { type: 'meta'; requestId: string; cached: boolean; model: string }
  | { type: 'delta'; text: string }
  | {
      type: 'done';
      stopReason: 'end_turn' | 'max_tokens' | 'refusal' | 'other';
      usage?: { inputTokens: number; outputTokens: number };
    }
  | { type: 'error'; code: ErrorCode; message: string; retryAfterMs?: number };
