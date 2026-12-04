import { MODE_META, MODES, type Mode } from '@glimpse/shared';
import {
  STREAM_PORT,
  type BackgroundRequest,
  type CaptureResponse,
  type PopupActionResponse,
  type StreamPortRequest,
} from '../lib/messages';
import { getSettings } from '../lib/settings';
import { streamGlimpse } from './api';
import { captureRegion } from './capture';
import { getActiveTab, sendToTab } from './tabs';
import { getToken } from './session';

// ---------------------------------------------------------------------------
// Install / context menus
// ---------------------------------------------------------------------------

const MENU_ROOT = 'glimpse';
const MENU_SNIP = 'glimpse:snip';

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: MENU_ROOT, title: 'Glimpse', contexts: ['selection'] });
    for (const mode of MODES) {
      chrome.contextMenus.create({
        id: `glimpse:mode:${mode}`,
        parentId: MENU_ROOT,
        title: `${MODE_META[mode].label} “%s”`,
        contexts: ['selection'],
      });
    }
    chrome.contextMenus.create({
      id: MENU_SNIP,
      title: 'Glimpse: snip an area',
      contexts: ['page', 'image', 'frame'],
    });
  });
  // Warm up the anonymous session so the first answer isn't slowed by sign-in.
  getToken().catch(() => undefined);
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab) return;
  const id = String(info.menuItemId);
  if (id === MENU_SNIP) {
    void sendToTab(tab, { type: 'glimpse/start-snip' }).catch(logFailure);
  } else if (id.startsWith('glimpse:mode:')) {
    const mode = id.slice('glimpse:mode:'.length) as Mode;
    void sendToTab(tab, {
      type: 'glimpse/open-selection',
      mode,
      ...(info.selectionText && { fallbackText: info.selectionText }),
    }).catch(logFailure);
  }
});

// ---------------------------------------------------------------------------
// Keyboard shortcuts
// ---------------------------------------------------------------------------

chrome.commands.onCommand.addListener(async (command, tab) => {
  const target = tab ?? (await getActiveTab());
  if (!target) return;
  if (command === 'snip-area') {
    await sendToTab(target, { type: 'glimpse/start-snip' }).catch(logFailure);
  } else if (command === 'explain-selection') {
    const { defaultMode } = await getSettings();
    await sendToTab(target, { type: 'glimpse/open-selection', mode: defaultMode }).catch(
      logFailure,
    );
  }
});

// ---------------------------------------------------------------------------
// One-shot messages (capture, popup actions)
// ---------------------------------------------------------------------------

chrome.runtime.onMessage.addListener((message: BackgroundRequest, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;

  if (message.type === 'glimpse/capture') {
    const windowId = sender.tab?.windowId;
    if (windowId === undefined) {
      sendResponse({ ok: false, error: 'No tab to capture' } satisfies CaptureResponse);
      return false;
    }
    captureRegion(windowId, message.rect, message.viewportWidth)
      .then((image) => sendResponse({ ok: true, image } satisfies CaptureResponse))
      .catch((err: unknown) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : 'Capture failed',
        } satisfies CaptureResponse),
      );
    return true; // async response
  }

  if (message.type === 'glimpse/popup-action') {
    (async () => {
      const tab = await getActiveTab();
      if (!tab) throw new Error('No active tab');
      if (message.action === 'snip') {
        await sendToTab(tab, { type: 'glimpse/start-snip' });
      } else {
        const { defaultMode } = await getSettings();
        await sendToTab(tab, { type: 'glimpse/open-selection', mode: defaultMode });
      }
    })()
      .then(() => sendResponse({ ok: true } satisfies PopupActionResponse))
      .catch((err: unknown) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : 'Something went wrong',
        } satisfies PopupActionResponse),
      );
    return true;
  }

  return false;
});

// ---------------------------------------------------------------------------
// Streaming: content script opens a port per answer; disconnecting cancels it.
// Fetching from the service worker sidesteps page CSP and CORS.
// ---------------------------------------------------------------------------

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== STREAM_PORT || port.sender?.id !== chrome.runtime.id) return;

  const controller = new AbortController();
  let open = true;
  port.onDisconnect.addListener(() => {
    open = false;
    controller.abort();
  });

  port.onMessage.addListener((msg: StreamPortRequest) => {
    if (msg.type !== 'start') return;
    void streamGlimpse(
      msg.request,
      (event) => {
        if (open) port.postMessage(event);
      },
      controller.signal,
    );
  });
});

function logFailure(err: unknown) {
  console.warn('[glimpse]', err instanceof Error ? err.message : err);
}
