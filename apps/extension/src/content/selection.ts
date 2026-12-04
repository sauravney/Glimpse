import type { Rect } from './geometry';

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'url', 'email', 'tel', '']);

function toRect(r: DOMRect): Rect | null {
  return r.width || r.height ? { x: r.left, y: r.top, width: r.width, height: r.height } : null;
}

/** The focused element, looking through open shadow roots (web components, editors). */
function deepActiveElement(): Element | null {
  let el: Element | null = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el;
}

/**
 * Reads the user's current selection, including text selected inside
 * <input>/<textarea> (which window.getSelection() doesn't report in Chrome).
 */
export function readSelection(): { text: string; rect: Rect | null } | null {
  const active = deepActiveElement();
  if (
    active instanceof HTMLTextAreaElement ||
    (active instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(active.type))
  ) {
    const { selectionStart: start, selectionEnd: end, value } = active;
    if (start !== null && end !== null && end > start) {
      return { text: value.slice(start, end), rect: toRect(active.getBoundingClientRect()) };
    }
  }

  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const text = selection.toString();
  if (!text.trim()) return null;
  return { text, rect: toRect(selection.getRangeAt(0).getBoundingClientRect()) };
}
