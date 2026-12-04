import type { GlimpseEvent } from './api';

/** Encode one event in SSE wire format. `event:` carries the type, `data:` the JSON payload. */
export function encodeSseEvent(event: GlimpseEvent): string {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

/**
 * Incremental SSE parser. Feed it decoded text chunks as they arrive; it calls
 * `onEvent` for every complete event and buffers partial ones across chunks.
 * Comment lines (`: ping`) are ignored.
 */
export function createSseParser(onEvent: (event: GlimpseEvent) => void) {
  let buffer = '';

  const flushBlock = (block: string) => {
    const dataLines: string[] = [];
    for (const rawLine of block.split('\n')) {
      const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
      if (line.startsWith('data:')) dataLines.push(line.slice(5).replace(/^ /, ''));
    }
    if (dataLines.length === 0) return;
    try {
      onEvent(JSON.parse(dataLines.join('\n')) as GlimpseEvent);
    } catch {
      // Malformed frame: ignore rather than kill the stream.
    }
  };

  return {
    push(chunk: string) {
      buffer += chunk.replace(/\r\n/g, '\n');
      let idx: number;
      while ((idx = buffer.indexOf('\n\n')) !== -1) {
        const block = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        flushBlock(block);
      }
    },
    end() {
      if (buffer.trim()) flushBlock(buffer);
      buffer = '';
    },
  };
}
