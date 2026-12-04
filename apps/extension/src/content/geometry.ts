/** Pure layout helpers for the in-page UI. All coordinates are CSS pixels in the viewport. */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface PanelPlacement {
  left: number;
  width: number;
  maxHeight: number;
  /** Exactly one of top/bottom is set: bottom anchors the panel above the content so it grows upwards. */
  top?: number;
  bottom?: number;
}

export const PANEL_WIDTH = 420;
export const PANEL_MAX_HEIGHT = 540;
/** Below this much room on either side of the anchor, the panel floats in the corner instead. */
export const PANEL_MIN_HEIGHT = 220;
const MARGIN = 12;
const GAP = 10;

export function clamp(n: number, min: number, max: number): number {
  return Math.min(Math.max(n, min), Math.max(min, max));
}

/**
 * Places the answer panel next to `anchor` (the selection or snipped area):
 * below it when there's room, otherwise above, otherwise pinned top-right so
 * it never covers the middle of a large snip.
 */
export function placePanel(anchor: Rect | null, viewport: Size): PanelPlacement {
  const width = Math.min(PANEL_WIDTH, viewport.width - MARGIN * 2);
  const fullHeight = Math.min(PANEL_MAX_HEIGHT, viewport.height - MARGIN * 2);

  if (!anchor) {
    const top = Math.max(MARGIN, Math.round(viewport.height * 0.12));
    return {
      left: Math.round((viewport.width - width) / 2),
      top,
      width,
      maxHeight: Math.min(fullHeight, viewport.height - top - MARGIN),
    };
  }

  const left = clamp(Math.round(anchor.x), MARGIN, viewport.width - width - MARGIN);
  const anchorBottom = anchor.y + anchor.height;
  const spaceBelow = viewport.height - anchorBottom - GAP - MARGIN;
  const spaceAbove = anchor.y - GAP - MARGIN;

  if (spaceBelow >= PANEL_MIN_HEIGHT && (spaceBelow >= 320 || spaceBelow >= spaceAbove)) {
    return {
      left,
      top: Math.round(anchorBottom + GAP),
      width,
      maxHeight: Math.min(fullHeight, spaceBelow),
    };
  }
  if (spaceAbove >= PANEL_MIN_HEIGHT) {
    return {
      left,
      bottom: Math.round(viewport.height - anchor.y + GAP),
      width,
      maxHeight: Math.min(fullHeight, spaceAbove),
    };
  }
  return {
    left: Math.max(MARGIN, viewport.width - width - MARGIN),
    top: MARGIN,
    width,
    maxHeight: fullHeight,
  };
}

/** Normalises a drag from (x1,y1) to (x2,y2) into a rect clipped to the viewport. */
export function rectFromPoints(
  a: { x: number; y: number },
  b: { x: number; y: number },
  viewport: Size,
): Rect {
  const x1 = clamp(Math.min(a.x, b.x), 0, viewport.width);
  const y1 = clamp(Math.min(a.y, b.y), 0, viewport.height);
  const x2 = clamp(Math.max(a.x, b.x), 0, viewport.width);
  const y2 = clamp(Math.max(a.y, b.y), 0, viewport.height);
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

/** Keeps a small floating element of `size` fully inside the viewport. */
export function clampPoint(
  point: { x: number; y: number },
  size: Size,
  viewport: Size,
): { x: number; y: number } {
  return {
    x: clamp(point.x, MARGIN, viewport.width - size.width - MARGIN),
    y: clamp(point.y, MARGIN, viewport.height - size.height - MARGIN),
  };
}
