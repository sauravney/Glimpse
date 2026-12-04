import { describe, expect, it } from 'vitest';
import { createSseParser, encodeSseEvent, type GlimpseEvent } from '../src';

describe('SSE parser', () => {
  it('round-trips events split across arbitrary chunk boundaries', () => {
    const events: GlimpseEvent[] = [
      { type: 'meta', requestId: 'r1', cached: false, model: 'm' },
      { type: 'delta', text: 'Hello\n\nworld' },
      { type: 'done', stopReason: 'end_turn' },
    ];
    const wire = ': ping\n\n' + events.map(encodeSseEvent).join('');
    const received: GlimpseEvent[] = [];
    const parser = createSseParser((e) => received.push(e));
    for (let i = 0; i < wire.length; i += 7) parser.push(wire.slice(i, i + 7));
    parser.end();
    expect(received).toEqual(events);
  });

  it('handles CRLF line endings and ignores malformed frames', () => {
    const received: GlimpseEvent[] = [];
    const parser = createSseParser((e) => received.push(e));
    parser.push('data: {not json}\r\n\r\ndata: {"type":"delta","text":"ok"}\r\n\r\n');
    expect(received).toEqual([{ type: 'delta', text: 'ok' }]);
  });
});
