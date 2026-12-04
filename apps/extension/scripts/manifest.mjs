/** Manifest V3 definition. Kept in code so version and API origin come from one place. */
export function createManifest({ version, apiBaseUrl }) {
  const apiOrigin = new URL(apiBaseUrl).origin;
  return {
    manifest_version: 3,
    name: 'Glimpse — Explain anything on screen',
    short_name: 'Glimpse',
    version,
    description:
      'Select or snip anything on a page and get an instant explanation, simplification, translation or summary.',
    minimum_chrome_version: '116',
    icons: {
      16: 'icons/icon-16.png',
      32: 'icons/icon-32.png',
      48: 'icons/icon-48.png',
      128: 'icons/icon-128.png',
    },
    action: {
      default_title: 'Glimpse',
      default_popup: 'popup.html',
      default_icon: { 16: 'icons/icon-16.png', 32: 'icons/icon-32.png' },
    },
    background: { service_worker: 'background.js', type: 'module' },
    content_scripts: [
      {
        matches: ['<all_urls>'],
        js: ['content.js'],
        run_at: 'document_idle',
      },
    ],
    // activeTab + scripting: inject into tabs opened before install.
    // <all_urls> host access: needed by captureVisibleTab for snips and implied by the content script anyway.
    permissions: ['storage', 'contextMenus', 'activeTab', 'scripting'],
    host_permissions: ['<all_urls>', `${apiOrigin}/*`],
    commands: {
      'explain-selection': {
        suggested_key: { default: 'Alt+Shift+G', mac: 'Alt+Shift+G' },
        description: 'Glimpse the selected text',
      },
      'snip-area': {
        suggested_key: { default: 'Alt+Shift+S', mac: 'Alt+Shift+S' },
        description: 'Snip an area of the screen',
      },
    },
  };
}
