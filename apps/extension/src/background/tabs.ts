import type { ContentCommand } from '../lib/messages';

const RESTRICTED =
  /^(chrome|chrome-extension|edge|about|devtools|view-source):|^https:\/\/chromewebstore\.google\.com|^https:\/\/chrome\.google\.com\/webstore/;

export class RestrictedPageError extends Error {
  constructor() {
    super(
      "Glimpse can't run on this page. Browser pages and the Chrome Web Store are off-limits to extensions.",
    );
  }
}

/**
 * Sends a command to the tab's content script, injecting it first if the tab
 * was open before the extension was installed or updated.
 */
export async function sendToTab(tab: chrome.tabs.Tab, command: ContentCommand): Promise<void> {
  if (tab.id === undefined) return;
  if (!tab.url || RESTRICTED.test(tab.url)) throw new RestrictedPageError();

  try {
    await chrome.tabs.sendMessage(tab.id, command);
  } catch {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    await chrome.tabs.sendMessage(tab.id, command);
  }
}

export async function getActiveTab(): Promise<chrome.tabs.Tab | undefined> {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab;
}
