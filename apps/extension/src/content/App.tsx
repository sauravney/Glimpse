import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Language, Mode } from '@glimpse/shared';
import type { BackgroundRequest, CaptureResponse } from '../lib/messages';
import {
  DEFAULT_SETTINGS,
  getSettings,
  onSettingsChanged,
  updateSettings,
  type Settings,
} from '../lib/settings';
import { commandBus } from './bus';
import { clampPoint, type Rect } from './geometry';
import { Panel } from './Panel';
import { readSelection } from './selection';
import { SelectionButton, SELECTION_BUTTON_SIZE } from './SelectionButton';
import { SnipOverlay } from './SnipOverlay';
import { normalizeSelectionText } from './text';
import type { Source } from './types';
import { isContextInvalidated, UPDATED_ERROR, useGlimpseStream } from './useGlimpseStream';

interface Session {
  source: Source;
  mode: Mode;
  language: Language;
}

function pageContext() {
  const pageTitle = document.title.trim().slice(0, 300);
  const pageHost = location.hostname.slice(0, 253);
  return { ...(pageTitle && { pageTitle }), ...(pageHost && { pageHost }) };
}

/** Waits until the browser has painted, so a just-removed overlay isn't in the screenshot. */
function nextPaint(): Promise<void> {
  return new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 16))),
  );
}

export function App({ host }: { host: HTMLElement }) {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [session, setSession] = useState<Session | null>(null);
  const [snipping, setSnipping] = useState(false);
  const [selectionButton, setSelectionButton] = useState<{ x: number; y: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { state: stream, start, reset } = useGlimpseStream();

  const settingsRef = useRef(settings);
  const sourceId = useRef(0);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  // Settings: load once, then follow changes made in the popup.
  useEffect(() => {
    let alive = true;
    getSettings()
      .then((s) => alive && setSettings(s))
      .catch(() => undefined);
    let off = () => {};
    try {
      off = onSettingsChanged(setSettings);
    } catch {
      // Context invalidated: keep defaults.
    }
    return () => {
      alive = false;
      off();
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), 3500);
    return () => window.clearTimeout(id);
  }, [notice]);

  const ask = useCallback(
    (source: Source, mode: Mode, opts: { language?: Language; fresh?: boolean } = {}) => {
      const language = opts.language ?? settingsRef.current.targetLanguage;
      setSession({ source, mode, language });
      setSelectionButton(null);
      start({
        mode,
        input: source.input,
        targetLanguage: language,
        context: pageContext(),
        ...(opts.fresh && { fresh: true }),
      });
    },
    [start],
  );

  const close = useCallback(() => {
    reset();
    setSession(null);
  }, [reset]);

  const askAboutSelection = useCallback(
    (mode: Mode, fallbackText?: string) => {
      const selection = readSelection();
      const { text, truncated } = normalizeSelectionText(selection?.text || fallbackText || '');
      if (!text) {
        setNotice('Select some text first, or press Alt+Shift+S to snip an area.');
        return;
      }
      ask(
        {
          id: ++sourceId.current,
          input: { kind: 'text', text },
          preview: { kind: 'text', text, truncated },
          anchor: selection?.rect ?? null,
        },
        mode,
      );
    },
    [ask],
  );

  const startSnip = useCallback(() => {
    close();
    setSelectionButton(null);
    setNotice(null);
    setSnipping(true);
  }, [close]);

  const cancelSnip = useCallback(() => setSnipping(false), []);

  const finishSnip = useCallback(
    async (rect: Rect) => {
      // Remove the overlay synchronously, then wait for a paint so it isn't captured.
      flushSync(() => setSnipping(false));
      await nextPaint();

      let res: CaptureResponse | undefined;
      try {
        res = await chrome.runtime.sendMessage<BackgroundRequest, CaptureResponse>({
          type: 'glimpse/capture',
          rect,
          viewportWidth: window.innerWidth,
        });
      } catch {
        res = {
          ok: false,
          error: isContextInvalidated() ? UPDATED_ERROR.message : 'Capture failed',
        };
      }
      if (!res?.ok) {
        setNotice(res?.error ?? 'Capture failed');
        return;
      }
      const { mediaType, data } = res.image;
      ask(
        {
          id: ++sourceId.current,
          input: { kind: 'image', mediaType, data },
          preview: { kind: 'image', src: `data:${mediaType};base64,${data}` },
          anchor: rect,
        },
        settingsRef.current.defaultMode,
      );
    },
    [ask],
  );

  // Commands from the background (shortcuts, context menu, popup).
  useEffect(
    () =>
      commandBus.subscribe((command) => {
        if (command.type === 'glimpse/start-snip') startSnip();
        else
          askAboutSelection(command.mode ?? settingsRef.current.defaultMode, command.fallbackText);
      }),
    [startSnip, askAboutSelection],
  );

  // Esc closes the panel.
  useEffect(() => {
    if (!session || snipping) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [session, snipping, close]);

  // Floating button after a mouse selection.
  useEffect(() => {
    const inHost = (e: Event) => e.composedPath().includes(host);
    const hide = (e: Event) => {
      if (!inHost(e)) setSelectionButton(null);
    };
    const onMouseUp = (e: MouseEvent) => {
      if (e.button !== 0 || inHost(e)) return;
      const s = settingsRef.current;
      if (!s.showSelectionButton || s.disabledHosts.includes(location.hostname)) return;
      if (isContextInvalidated()) return;
      const { clientX, clientY } = e;
      // The selection is finalised after mouseup; read it on the next task.
      window.setTimeout(() => {
        const selection = readSelection();
        if (!selection || selection.text.trim().length < 2) {
          setSelectionButton(null);
          return;
        }
        setSelectionButton(
          clampPoint({ x: clientX + 8, y: clientY + 14 }, SELECTION_BUTTON_SIZE, {
            width: window.innerWidth,
            height: window.innerHeight,
          }),
        );
      }, 0);
    };
    const onScroll = () => setSelectionButton(null);

    document.addEventListener('mouseup', onMouseUp, true);
    document.addEventListener('mousedown', hide, true);
    document.addEventListener('keydown', hide, true);
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => {
      document.removeEventListener('mouseup', onMouseUp, true);
      document.removeEventListener('mousedown', hide, true);
      document.removeEventListener('keydown', hide, true);
      document.removeEventListener('scroll', onScroll, true);
    };
  }, [host]);

  return (
    <div className={`glimpse theme-${settings.theme}`}>
      {selectionButton && !snipping && (
        <SelectionButton
          x={selectionButton.x}
          y={selectionButton.y}
          mode={settings.defaultMode}
          onActivate={() => askAboutSelection(settingsRef.current.defaultMode)}
        />
      )}

      {session && !snipping && (
        <Panel
          key={session.source.id}
          source={session.source}
          mode={session.mode}
          language={session.language}
          stream={stream}
          onModeChange={(mode) => ask(session.source, mode, { language: session.language })}
          onLanguageChange={(language) => {
            updateSettings({ targetLanguage: language }).catch(() => undefined);
            ask(session.source, session.mode, { language });
          }}
          onRegenerate={() =>
            ask(session.source, session.mode, { language: session.language, fresh: true })
          }
          onRetry={() => ask(session.source, session.mode, { language: session.language })}
          onClose={close}
        />
      )}

      {snipping && <SnipOverlay onComplete={finishSnip} onCancel={cancelSnip} />}

      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </div>
  );
}
