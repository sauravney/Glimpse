import type { GlimpseEvent, GlimpseRequest, Mode } from '@glimpse/shared';

/** Long-lived port used to stream one answer from background → content script. */
export const STREAM_PORT = 'glimpse/stream';

export type StreamPortRequest = { type: 'start'; request: GlimpseRequest };
export type StreamPortMessage = GlimpseEvent;

/** Background → content script. */
export type ContentCommand =
  | { type: 'glimpse/open-selection'; mode?: Mode; fallbackText?: string }
  | { type: 'glimpse/start-snip' };

export interface ViewportRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Content script / popup → background (one-shot messages). */
export type BackgroundRequest =
  | { type: 'glimpse/capture'; rect: ViewportRect; viewportWidth: number }
  | { type: 'glimpse/popup-action'; action: 'snip' | 'explain-selection' };

export type CaptureResponse =
  | { ok: true; image: { mediaType: 'image/jpeg'; data: string } }
  | { ok: false; error: string };

export type PopupActionResponse = { ok: true } | { ok: false; error: string };

export function isContentCommand(msg: unknown): msg is ContentCommand {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    typeof (msg as { type?: unknown }).type === 'string' &&
    (msg as { type: string }).type.startsWith('glimpse/')
  );
}
