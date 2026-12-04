import type { FastifyReply } from 'fastify';
import { encodeSseEvent, type GlimpseEvent } from '@glimpse/shared';

export interface SseStream {
  send(event: GlimpseEvent): void;
  end(): void;
  /** Aborted when the client disconnects before we finish. */
  readonly signal: AbortSignal;
}

const HEARTBEAT_MS = 15_000;

/**
 * Take over the raw response and switch it to text/event-stream. Headers set
 * earlier on the reply (CORS, request id, rate-limit info) are carried over.
 */
export function openSse(reply: FastifyReply): SseStream {
  const raw = reply.raw;
  const controller = new AbortController();

  reply.hijack();
  raw.writeHead(200, {
    ...(reply.getHeaders() as Record<string, string>),
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no', // disable proxy buffering (nginx)
  });
  raw.flushHeaders();

  // Keeps idle proxies/load balancers from closing the connection while the model thinks.
  const heartbeat = setInterval(() => raw.write(': ping\n\n'), HEARTBEAT_MS);
  heartbeat.unref();

  raw.on('close', () => {
    clearInterval(heartbeat);
    if (!raw.writableEnded) controller.abort();
  });

  return {
    signal: controller.signal,
    send(event) {
      if (!raw.writableEnded && !raw.destroyed) raw.write(encodeSseEvent(event));
    },
    end() {
      clearInterval(heartbeat);
      if (!raw.writableEnded) raw.end();
    },
  };
}
