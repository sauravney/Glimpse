import type { ViewportRect } from '../lib/messages';

/** Claude downsamples anything larger; sending more pixels only costs bandwidth and tokens. */
const MAX_EDGE = 1568;
const JPEG_QUALITY = 0.85;

/**
 * Captures the visible tab and crops it to `rect` (CSS pixels in the page's
 * viewport). The capture is in device pixels, so we derive the scale from the
 * capture width vs. the viewport width — robust to devicePixelRatio and zoom.
 */
export async function captureRegion(
  windowId: number,
  rect: ViewportRect,
  viewportWidth: number,
): Promise<{ mediaType: 'image/jpeg'; data: string }> {
  const dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
  const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());

  try {
    const scale = bitmap.width / viewportWidth;
    const sx = clamp(Math.round(rect.x * scale), 0, bitmap.width - 1);
    const sy = clamp(Math.round(rect.y * scale), 0, bitmap.height - 1);
    const sw = clamp(Math.round(rect.width * scale), 1, bitmap.width - sx);
    const sh = clamp(Math.round(rect.height * scale), 1, bitmap.height - sy);

    const fit = Math.min(1, MAX_EDGE / Math.max(sw, sh));
    const dw = Math.max(1, Math.round(sw * fit));
    const dh = Math.max(1, Math.round(sh * fit));

    const canvas = new OffscreenCanvas(dw, dh);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    // JPEG has no alpha; paint white so transparent regions don't turn black.
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, dw, dh);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, dw, dh);

    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY });
    return { mediaType: 'image/jpeg', data: await toBase64(blob) };
  } finally {
    bitmap.close();
  }
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}
