import type { GlimpseInput } from '@glimpse/shared';
import type { Rect } from './geometry';

/** What the user asked about: a text selection or a snipped image. */
export interface Source {
  /** Changes for every new selection/snip; used to reset panel position. */
  id: number;
  input: GlimpseInput;
  preview: { kind: 'text'; text: string; truncated: boolean } | { kind: 'image'; src: string };
  /** Where the content is on screen, for placing the panel next to it. */
  anchor: Rect | null;
}
