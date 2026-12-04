import { useCallback, useEffect, useRef, useState } from 'react';
import type { ErrorCode, GlimpseEvent, GlimpseRequest } from '@glimpse/shared';
import { STREAM_PORT, type StreamPortRequest } from '../lib/messages';

export type StreamStatus = 'idle' | 'loading' | 'streaming' | 'done' | 'error';
type StopReason = Extract<GlimpseEvent, { type: 'done' }>['stopReason'];

export interface StreamError {
  code: ErrorCode | 'disconnected' | 'extension_updated';
  message: string;
  retryAfterMs?: number;
}

export interface StreamState {
  status: StreamStatus;
  text: string;
  cached: boolean;
  stopReason?: StopReason;
  error?: StreamError;
}

const IDLE: StreamState = { status: 'idle', text: '', cached: false };

/** True once the extension has been reloaded/updated and this content script is orphaned. */
export function isContextInvalidated(): boolean {
  try {
    return !chrome.runtime?.id;
  } catch {
    return true;
  }
}

export const UPDATED_ERROR: StreamError = {
  code: 'extension_updated',
  message: 'Glimpse was updated. Refresh this page to keep using it.',
};

/**
 * Streams one answer at a time through a port to the background worker.
 * Starting a new request or unmounting disconnects the previous port, which
 * aborts the upstream request.
 */
export function useGlimpseStream() {
  const [state, setState] = useState<StreamState>(IDLE);
  const portRef = useRef<chrome.runtime.Port | null>(null);

  const cancel = useCallback(() => {
    const port = portRef.current;
    portRef.current = null;
    try {
      port?.disconnect();
    } catch {
      // Already gone (context invalidated or worker restarted).
    }
  }, []);

  const start = useCallback(
    (request: GlimpseRequest) => {
      cancel();
      if (isContextInvalidated()) {
        setState({ ...IDLE, status: 'error', error: UPDATED_ERROR });
        return;
      }

      let port: chrome.runtime.Port;
      try {
        port = chrome.runtime.connect({ name: STREAM_PORT });
      } catch {
        setState({ ...IDLE, status: 'error', error: UPDATED_ERROR });
        return;
      }
      portRef.current = port;
      setState({ ...IDLE, status: 'loading' });

      let finished = false;
      port.onMessage.addListener((event: GlimpseEvent) => {
        if (portRef.current !== port) return;
        switch (event.type) {
          case 'meta':
            setState((s) => ({ ...s, cached: event.cached }));
            break;
          case 'delta':
            setState((s) => ({ ...s, status: 'streaming', text: s.text + event.text }));
            break;
          case 'done':
            finished = true;
            setState((s) => ({ ...s, status: 'done', stopReason: event.stopReason }));
            cancel();
            break;
          case 'error':
            finished = true;
            setState((s) => ({
              ...s,
              status: 'error',
              error: {
                code: event.code,
                message: event.message,
                ...(event.retryAfterMs ? { retryAfterMs: event.retryAfterMs } : {}),
              },
            }));
            cancel();
            break;
        }
      });

      port.onDisconnect.addListener(() => {
        if (portRef.current !== port) return;
        portRef.current = null;
        if (finished) return;
        setState((s) => ({
          ...s,
          status: 'error',
          error: isContextInvalidated()
            ? UPDATED_ERROR
            : { code: 'disconnected', message: 'Lost the connection to Glimpse. Try again.' },
        }));
      });

      port.postMessage({ type: 'start', request } satisfies StreamPortRequest);
    },
    [cancel],
  );

  const reset = useCallback(() => {
    cancel();
    setState(IDLE);
  }, [cancel]);

  useEffect(() => cancel, [cancel]);

  return { state, start, cancel, reset };
}
