import { describe, expect, it } from 'vitest';
import { LIMITS } from '@glimpse/shared';
import {
  PANEL_MIN_HEIGHT,
  PANEL_WIDTH,
  clampPoint,
  placePanel,
  rectFromPoints,
} from '../src/content/geometry';
import { normalizeSelectionText, previewText } from '../src/content/text';

const viewport = { width: 1280, height: 800 };

describe('placePanel', () => {
  it('centres the panel when there is no anchor', () => {
    const p = placePanel(null, viewport);
    expect(p.left).toBe((1280 - PANEL_WIDTH) / 2);
    expect(p.top).toBeGreaterThan(0);
    expect(p.bottom).toBeUndefined();
  });

  it('places below the anchor when there is room', () => {
    const p = placePanel({ x: 100, y: 100, width: 200, height: 20 }, viewport);
    expect(p.top).toBe(130);
    expect(p.left).toBe(100);
    expect(p.maxHeight).toBeGreaterThanOrEqual(PANEL_MIN_HEIGHT);
  });

  it('places above the anchor near the bottom of the viewport', () => {
    const p = placePanel({ x: 100, y: 700, width: 200, height: 20 }, viewport);
    expect(p.top).toBeUndefined();
    expect(p.bottom).toBe(800 - 700 + 10);
    expect(p.maxHeight).toBeLessThanOrEqual(700);
  });

  it('pins to the top-right corner when the anchor fills the viewport', () => {
    const p = placePanel({ x: 0, y: 50, width: 1280, height: 700 }, viewport);
    expect(p.top).toBe(12);
    expect(p.left).toBe(1280 - PANEL_WIDTH - 12);
  });

  it('keeps the panel horizontally inside the viewport', () => {
    const p = placePanel({ x: 1250, y: 100, width: 20, height: 20 }, viewport);
    expect(p.left + p.width).toBeLessThanOrEqual(1280 - 12);
  });

  it('shrinks the panel on narrow viewports', () => {
    const p = placePanel(null, { width: 320, height: 600 });
    expect(p.width).toBe(296);
    expect(p.left).toBe(12);
  });
});

describe('rectFromPoints', () => {
  it('normalises a drag in any direction and clips to the viewport', () => {
    expect(rectFromPoints({ x: 300, y: 300 }, { x: 100, y: 50 }, viewport)).toEqual({
      x: 100,
      y: 50,
      width: 200,
      height: 250,
    });
    expect(rectFromPoints({ x: -20, y: 10 }, { x: 2000, y: 900 }, viewport)).toEqual({
      x: 0,
      y: 10,
      width: 1280,
      height: 790,
    });
  });
});

describe('clampPoint', () => {
  it('keeps a floating element inside the viewport', () => {
    expect(clampPoint({ x: 1275, y: -5 }, { width: 90, height: 30 }, viewport)).toEqual({
      x: 1280 - 90 - 12,
      y: 12,
    });
  });
});

describe('normalizeSelectionText', () => {
  it('trims, strips invisible characters and collapses blank lines', () => {
    const { text, truncated } = normalizeSelectionText(
      '  Hello\u00A0\u200Bworld  \r\n\r\n\r\n\r\nNext\tline  \n',
    );
    expect(text).toBe('Hello world\n\nNext\tline');
    expect(truncated).toBe(false);
  });

  it('truncates long selections at a word boundary within the API limit', () => {
    const { text, truncated } = normalizeSelectionText('word '.repeat(LIMITS.maxTextChars));
    expect(truncated).toBe(true);
    expect(text.length).toBeLessThanOrEqual(LIMITS.maxTextChars);
    expect(text.endsWith('word')).toBe(true);
  });

  it('returns empty text for whitespace-only selections', () => {
    expect(normalizeSelectionText(' \n\t ').text).toBe('');
  });
});

describe('previewText', () => {
  it('flattens and ellipsises long text', () => {
    expect(previewText('a\n\nb')).toBe('a b');
    const long = previewText('x'.repeat(500), 20);
    expect(long).toHaveLength(20);
    expect(long.endsWith('…')).toBe(true);
  });
});
