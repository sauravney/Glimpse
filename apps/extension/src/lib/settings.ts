import { LANGUAGES, MODES, type Language, type Mode } from '@glimpse/shared';

export interface Settings {
  defaultMode: Mode;
  targetLanguage: Language;
  /** Show the floating Glimpse button when text is selected. */
  showSelectionButton: boolean;
  theme: 'system' | 'light' | 'dark';
  /** Hostnames where the selection button is hidden. Shortcuts still work. */
  disabledHosts: string[];
}

export const DEFAULT_SETTINGS: Settings = {
  defaultMode: 'explain',
  targetLanguage: guessLanguage(),
  showSelectionButton: true,
  theme: 'system',
  disabledHosts: [],
};

function guessLanguage(): Language {
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(
      navigator.language.split('-')[0] ?? 'en',
    );
    const match = LANGUAGES.find((l) => l === name);
    return match ?? 'English';
  } catch {
    return 'English';
  }
}

/** Validate on read: storage may contain values written by an older version. */
function sanitize(raw: Partial<Settings>): Settings {
  const s = { ...DEFAULT_SETTINGS, ...raw };
  return {
    defaultMode: MODES.includes(s.defaultMode) ? s.defaultMode : DEFAULT_SETTINGS.defaultMode,
    targetLanguage: LANGUAGES.includes(s.targetLanguage)
      ? s.targetLanguage
      : DEFAULT_SETTINGS.targetLanguage,
    showSelectionButton: s.showSelectionButton !== false,
    theme: ['system', 'light', 'dark'].includes(s.theme) ? s.theme : 'system',
    disabledHosts: Array.isArray(s.disabledHosts)
      ? s.disabledHosts.filter((h) => typeof h === 'string')
      : [],
  };
}

export async function getSettings(): Promise<Settings> {
  const raw = (await chrome.storage.sync.get('settings')) as { settings?: Partial<Settings> };
  return sanitize(raw.settings ?? {});
}

export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = sanitize({ ...(await getSettings()), ...patch });
  await chrome.storage.sync.set({ settings: next });
  return next;
}

export function onSettingsChanged(cb: (s: Settings) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'sync' && changes.settings) cb(sanitize(changes.settings.newValue ?? {}));
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
