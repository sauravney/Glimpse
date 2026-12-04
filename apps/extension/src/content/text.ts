import { LIMITS } from '@glimpse/shared';

/**
 * Cleans up selected text before sending it: trims, strips invisible
 * characters, collapses runs of blank lines (common when selecting
 * across layout elements) while keeping indentation, and truncates to the API limit.
 */
export function normalizeSelectionText(raw: string): { text: string; truncated: boolean } {
  const cleaned = raw
    .replace(/\r\n?/g, '\n')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (cleaned.length <= LIMITS.maxTextChars) return { text: cleaned, truncated: false };

  // Prefer cutting at a word boundary so the model doesn't see half a word.
  const hard = cleaned.slice(0, LIMITS.maxTextChars);
  const lastSpace = hard.search(/\s\S*$/);
  const text = (lastSpace > LIMITS.maxTextChars * 0.9 ? hard.slice(0, lastSpace) : hard).trimEnd();
  return { text, truncated: true };
}

/** Short single-line preview of a selection for the panel header. */
export function previewText(text: string, max = 180): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}
