import { useEffect, useState } from 'react';
import { LANGUAGES, MODE_META, MODES, type Language, type Mode } from '@glimpse/shared';
import { checkHealth } from '../background/api';
import type { BackgroundRequest, PopupActionResponse } from '../lib/messages';
import { getSettings, onSettingsChanged, updateSettings, type Settings } from '../lib/settings';
import { Logo, ScissorsIcon, TextCursorIcon } from '../ui/icons';

type Health = 'checking' | 'online' | 'offline';

function useSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  useEffect(() => {
    void getSettings().then(setSettings);
    return onSettingsChanged(setSettings);
  }, []);
  const update = (patch: Partial<Settings>) => {
    // Optimistic: the storage listener confirms with the sanitised value.
    setSettings((s) => (s ? { ...s, ...patch } : s));
    void updateSettings(patch).then(setSettings);
  };
  return [settings, update] as const;
}

function useActiveHost(): string | null {
  const [host, setHost] = useState<string | null>(null);
  useEffect(() => {
    void chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
      try {
        const url = new URL(tab?.url ?? '');
        if (url.protocol === 'http:' || url.protocol === 'https:') setHost(url.hostname);
      } catch {
        // No URL (restricted page).
      }
    });
  }, []);
  return host;
}

function useShortcuts(): Record<string, string> {
  const [shortcuts, setShortcuts] = useState<Record<string, string>>({});
  useEffect(() => {
    void chrome.commands
      .getAll()
      .then((commands) =>
        setShortcuts(Object.fromEntries(commands.map((c) => [c.name ?? '', c.shortcut ?? '']))),
      );
  }, []);
  return shortcuts;
}

export function Popup() {
  const [settings, update] = useSettings();
  const host = useActiveHost();
  const shortcuts = useShortcuts();
  const [health, setHealth] = useState<Health>('checking');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void checkHealth().then((ok) => setHealth(ok ? 'online' : 'offline'));
  }, []);

  useEffect(() => {
    if (settings) document.documentElement.dataset.theme = settings.theme;
  }, [settings]);

  const run = async (action: 'snip' | 'explain-selection') => {
    setError(null);
    try {
      const res = await chrome.runtime.sendMessage<BackgroundRequest, PopupActionResponse>({
        type: 'glimpse/popup-action',
        action,
      });
      if (res?.ok) window.close();
      else setError(res?.error ?? 'Something went wrong');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    }
  };

  if (!settings) return <div className="popup loading" />;

  const hostDisabled = host !== null && settings.disabledHosts.includes(host);
  const toggleHost = () => {
    if (!host) return;
    update({
      disabledHosts: hostDisabled
        ? settings.disabledHosts.filter((h) => h !== host)
        : [...settings.disabledHosts, host],
    });
  };

  return (
    <div className="popup">
      <header className="header">
        <Logo size={26} />
        <div className="title">
          <h1>Glimpse</h1>
          <p>Explain anything on screen</p>
        </div>
        <span
          className={`status ${health}`}
          title={
            health === 'online'
              ? 'Connected to the Glimpse server'
              : health === 'offline'
                ? `Can't reach ${__API_BASE_URL__}`
                : 'Checking connection…'
          }
        >
          <span className="dot" />
          {health === 'online' ? 'Online' : health === 'offline' ? 'Offline' : '…'}
        </span>
      </header>

      <div className="actions">
        <button type="button" className="action" onClick={() => void run('explain-selection')}>
          <TextCursorIcon size={18} />
          <span className="action-label">
            {MODE_META[settings.defaultMode].label} selection
            <small>Select text on the page first</small>
          </span>
          <Kbd value={shortcuts['explain-selection']} />
        </button>
        <button type="button" className="action" onClick={() => void run('snip')}>
          <ScissorsIcon size={18} />
          <span className="action-label">
            Snip an area
            <small>Images, charts, code, anything</small>
          </span>
          <Kbd value={shortcuts['snip-area']} />
        </button>
      </div>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <section className="settings" aria-label="Settings">
        <label className="row">
          <span>Default mode</span>
          <select
            value={settings.defaultMode}
            onChange={(e) => update({ defaultMode: e.target.value as Mode })}
          >
            {MODES.map((m) => (
              <option key={m} value={m}>
                {MODE_META[m].label}
              </option>
            ))}
          </select>
        </label>

        <label className="row">
          <span>Translate into</span>
          <select
            value={settings.targetLanguage}
            onChange={(e) => update({ targetLanguage: e.target.value as Language })}
          >
            {LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </label>

        <label className="row">
          <span>Theme</span>
          <select
            value={settings.theme}
            onChange={(e) => update({ theme: e.target.value as Settings['theme'] })}
          >
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>

        <Toggle
          label="Show button when I select text"
          checked={settings.showSelectionButton}
          onChange={(v) => update({ showSelectionButton: v })}
        />
        {host && settings.showSelectionButton && (
          <Toggle label={`Show it on ${host}`} checked={!hostDisabled} onChange={toggleHost} />
        )}
      </section>

      <footer className="footer">
        <button
          type="button"
          className="link"
          onClick={() => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })}
        >
          Change shortcuts
        </button>
        <span>v{chrome.runtime.getManifest().version}</span>
      </footer>
    </div>
  );
}

function Kbd({ value }: { value: string | undefined }) {
  if (value === undefined) return null;
  if (!value) return <span className="kbd unset">No shortcut</span>;
  return <kbd className="kbd">{value}</kbd>;
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="row toggle">
      <span>{label}</span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}
