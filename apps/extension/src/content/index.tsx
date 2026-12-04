import { createRoot } from 'react-dom/client';
import { isContentCommand } from '../lib/messages';
import { App } from './App';
import { commandBus } from './bus';
import css from './styles.css?inline';

declare global {
  interface Window {
    /** Set by the running instance so a re-injected copy (after an update) can replace it. */
    __glimpseTeardown?: () => void;
  }
}

// The background re-injects us into tabs that were open before an install or
// update; the old copy is orphaned by then, so remove it before starting.
window.__glimpseTeardown?.();

const host = document.createElement('glimpse-root');
// Zero-size fixed host: children position themselves against the viewport.
host.style.cssText =
  'all: initial !important; position: fixed !important; top: 0 !important; left: 0 !important; width: 0 !important; height: 0 !important; z-index: 2147483647 !important;';
const shadow = host.attachShadow({ mode: 'closed' });

const style = document.createElement('style');
style.textContent = css;
shadow.appendChild(style);

const container = document.createElement('div');
shadow.appendChild(container);
// documentElement rather than body: survives SPAs that replace <body>.
document.documentElement.appendChild(host);

// Register synchronously: the background sends a command right after injecting us.
const onMessage = (
  message: unknown,
  sender: chrome.runtime.MessageSender,
  sendResponse: (response: { ok: true }) => void,
) => {
  if (sender.id !== chrome.runtime.id || !isContentCommand(message)) return false;
  commandBus.emit(message);
  sendResponse({ ok: true });
  return false;
};
chrome.runtime.onMessage.addListener(onMessage);

const root = createRoot(container);
root.render(<App host={host} />);

window.__glimpseTeardown = () => {
  try {
    chrome.runtime.onMessage.removeListener(onMessage);
  } catch {
    // Orphaned context: the listener is already dead.
  }
  root.unmount();
  host.remove();
};
