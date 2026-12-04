import {
  createSseParser,
  type ApiErrorBody,
  type GlimpseEvent,
  type GlimpseRequest,
} from '@glimpse/shared';
import { getToken, SessionError } from './session';

/**
 * Streams one Glimpse answer from the API, emitting parsed events. Always ends
 * with exactly one terminal event (`done` or `error`) unless aborted.
 */
export async function streamGlimpse(
  request: GlimpseRequest,
  emit: (event: GlimpseEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  let terminal = false;
  const send = (event: GlimpseEvent) => {
    if (signal.aborted || terminal) return;
    if (event.type === 'done' || event.type === 'error') terminal = true;
    emit(event);
  };

  try {
    const call = async (token: string) =>
      fetch(`${__API_BASE_URL__}/v1/glimpse`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'text/event-stream',
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(request),
        signal,
      });

    let res = await call(await getToken());
    if (res.status === 401) res = await call(await getToken({ forceRefresh: true }));

    if (!res.ok || !res.body) {
      const body = (await res.json().catch(() => null)) as ApiErrorBody | null;
      const retryAfter = Number(res.headers.get('retry-after'));
      send({
        type: 'error',
        code: body?.error.code ?? (res.status === 429 ? 'rate_limited' : 'internal'),
        message: body?.error.message ?? `Request failed (${res.status})`,
        ...((body?.error.retryAfterMs ?? retryAfter)
          ? { retryAfterMs: body?.error.retryAfterMs ?? retryAfter * 1000 }
          : {}),
      });
      return;
    }

    const parser = createSseParser(send);
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      parser.push(value);
    }
    parser.end();

    if (!terminal) {
      send({ type: 'error', code: 'upstream_error', message: 'The connection was interrupted.' });
    }
  } catch (err) {
    if (signal.aborted) return;
    if (err instanceof SessionError) {
      send({
        type: 'error',
        code: err.status === 429 ? 'rate_limited' : 'unauthorized',
        message: err.message,
      });
      return;
    }
    send({
      type: 'error',
      code: 'upstream_error',
      message: "Couldn't reach Glimpse. Check your connection and try again.",
    });
  }
}

export async function checkHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${__API_BASE_URL__}/healthz`, { signal: AbortSignal.timeout(4000) });
    return res.ok;
  } catch {
    return false;
  }
}
