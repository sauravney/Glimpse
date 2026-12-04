export const MODES = ['explain', 'simplify', 'translate', 'summarise'] as const;
export type Mode = (typeof MODES)[number];

export const MODE_META: Record<Mode, { label: string; hint: string }> = {
  explain: { label: 'Explain', hint: 'What does this mean?' },
  simplify: { label: 'Simplify', hint: 'Say it in plain words' },
  translate: { label: 'Translate', hint: 'Translate into your language' },
  summarise: { label: 'Summarise', hint: 'Key points only' },
};

/** Languages offered in the UI. The value is sent to the model verbatim. */
export const LANGUAGES = [
  'English',
  'Hindi',
  'Spanish',
  'French',
  'German',
  'Portuguese',
  'Italian',
  'Japanese',
  'Korean',
  'Chinese (Simplified)',
  'Arabic',
  'Russian',
  'Bengali',
  'Tamil',
  'Telugu',
  'Marathi',
  'Turkish',
  'Indonesian',
] as const;
export type Language = (typeof LANGUAGES)[number];

/**
 * Modes whose answer depends on where the content was found. For these we send
 * page context to the model (and include it in the cache key). Simplify and
 * translate are context-free, which keeps their cache hit rate high.
 */
export const CONTEXT_SENSITIVE_MODES: ReadonlySet<Mode> = new Set<Mode>(['explain', 'summarise']);
