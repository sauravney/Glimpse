import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { LANGUAGES, MODE_META, MODES, type Language, type Mode } from '@glimpse/shared';
import { CheckIcon, CloseIcon, CopyIcon, BoltIcon, Logo, RefreshIcon } from '../ui/icons';
import { Answer } from './Answer';
import { clamp, placePanel } from './geometry';
import { previewText } from './text';
import type { Source } from './types';
import type { StreamState } from './useGlimpseStream';

interface PanelProps {
  source: Source;
  mode: Mode;
  language: Language;
  stream: StreamState;
  onModeChange: (mode: Mode) => void;
  onLanguageChange: (language: Language) => void;
  onRegenerate: () => void;
  onRetry: () => void;
  onClose: () => void;
}

/** Errors the user can't fix by retrying right away. */
const NO_RETRY = new Set(['quota_exceeded', 'refused', 'bad_request', 'extension_updated']);

export function Panel({
  source,
  mode,
  language,
  stream,
  onModeChange,
  onLanguageChange,
  onRegenerate,
  onRetry,
  onClose,
}: PanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  const [dragOffset, setDragOffset] = useState<{ left: number; top: number } | null>(null);
  const placement = useMemo(() => placePanel(source.anchor, viewport), [source.anchor, viewport]);

  useEffect(() => {
    const onResize = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
      setDragOffset(null);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Focus the panel so keyboard users land in it (and Esc works immediately).
  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true });
  }, []);

  const startDrag = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button, select')) return;
    const panel = panelRef.current;
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    const dx = e.clientX - rect.left;
    const dy = e.clientY - rect.top;
    const header = e.currentTarget;
    header.setPointerCapture(e.pointerId);
    e.preventDefault();

    const move = (ev: PointerEvent) => {
      setDragOffset({
        left: clamp(ev.clientX - dx, 0, window.innerWidth - rect.width),
        top: clamp(ev.clientY - dy, 0, window.innerHeight - 48),
      });
    };
    const end = () => {
      header.removeEventListener('pointermove', move);
      header.removeEventListener('pointerup', end);
      header.removeEventListener('pointercancel', end);
    };
    header.addEventListener('pointermove', move);
    header.addEventListener('pointerup', end);
    header.addEventListener('pointercancel', end);
  };

  const style: CSSProperties = dragOffset
    ? {
        left: dragOffset.left,
        top: dragOffset.top,
        width: placement.width,
        maxHeight: Math.max(200, viewport.height - dragOffset.top - 12),
      }
    : {
        left: placement.left,
        width: placement.width,
        maxHeight: placement.maxHeight,
        ...(placement.top !== undefined ? { top: placement.top } : { bottom: placement.bottom }),
      };

  const busy = stream.status === 'loading' || stream.status === 'streaming';
  const hasText = stream.text.length > 0;

  return (
    <div
      ref={panelRef}
      className="panel"
      style={style}
      role="dialog"
      aria-label="Glimpse answer"
      tabIndex={-1}
    >
      <header className="panel-header" onPointerDown={startDrag}>
        <Logo size={20} />
        <span className="panel-title">Glimpse</span>
        {stream.cached && stream.status === 'done' && (
          <span className="badge" title="Served instantly from cache">
            <BoltIcon size={11} /> Instant
          </span>
        )}
        <span className="spacer" />
        <button
          type="button"
          className="icon-btn"
          onClick={onClose}
          aria-label="Close"
          title="Close (Esc)"
        >
          <CloseIcon />
        </button>
      </header>

      <div className="modes" role="tablist" aria-label="Mode">
        {MODES.map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={m === mode}
            className={m === mode ? 'mode active' : 'mode'}
            title={MODE_META[m].hint}
            onClick={() => m !== mode && onModeChange(m)}
          >
            {MODE_META[m].label}
          </button>
        ))}
      </div>

      {mode === 'translate' && (
        <label className="lang-row">
          <span>Into</span>
          <select
            value={language}
            onChange={(e) => onLanguageChange(e.target.value as Language)}
            aria-label="Target language"
          >
            {LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </label>
      )}

      <div
        className="source"
        title={source.preview.kind === 'text' ? source.preview.text.slice(0, 1000) : ''}
      >
        {source.preview.kind === 'text' ? (
          <>
            <p className="source-text">“{previewText(source.preview.text)}”</p>
            {source.preview.truncated && (
              <p className="note">Long selection: only the first part was sent.</p>
            )}
          </>
        ) : (
          <img className="source-img" src={source.preview.src} alt="Snipped area" />
        )}
      </div>

      <div className="answer" aria-live="polite" aria-busy={busy}>
        {stream.status === 'loading' && !hasText && (
          <div className="skeleton" aria-label="Thinking">
            <span />
            <span />
            <span />
          </div>
        )}
        {hasText && <Answer text={stream.text} />}
        {stream.status === 'streaming' && <span className="cursor" aria-hidden="true" />}

        {stream.status === 'done' && stream.stopReason === 'max_tokens' && (
          <p className="note">The answer was cut short. Try Summarise for a shorter version.</p>
        )}
        {stream.status === 'done' && stream.stopReason === 'refusal' && (
          <p className="note">Glimpse can't help with this content.</p>
        )}
        {stream.status === 'done' && !hasText && stream.stopReason !== 'refusal' && (
          <p className="note">No answer came back. Try regenerating.</p>
        )}

        {stream.status === 'error' && stream.error && (
          <ErrorBox
            message={stream.error.message}
            retryAfterMs={stream.error.retryAfterMs}
            canRetry={!NO_RETRY.has(stream.error.code)}
            onRetry={onRetry}
          />
        )}
      </div>

      <footer className="panel-footer">
        <CopyButton text={stream.text} disabled={!hasText || busy} />
        <button
          type="button"
          className="btn ghost"
          onClick={onRegenerate}
          disabled={busy}
          title="Ask again for a fresh answer"
        >
          <RefreshIcon size={14} /> Regenerate
        </button>
      </footer>
    </div>
  );
}

function ErrorBox({
  message,
  retryAfterMs,
  canRetry,
  onRetry,
}: {
  message: string;
  retryAfterMs?: number | undefined;
  canRetry: boolean;
  onRetry: () => void;
}) {
  const remaining = useCountdown(retryAfterMs);
  return (
    <div className="error" role="alert">
      <p>{message}</p>
      {canRetry && (
        <button type="button" className="btn" onClick={onRetry} disabled={remaining > 0}>
          {remaining > 0 ? `Try again in ${remaining}s` : 'Try again'}
        </button>
      )}
    </div>
  );
}

/** Seconds left until `ms` from mount has elapsed. */
function useCountdown(ms: number | undefined): number {
  const [deadline] = useState(() => (ms ? Date.now() + ms : 0));
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!deadline) return;
    const id = window.setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= deadline) window.clearInterval(id);
    }, 250);
    return () => window.clearInterval(id);
  }, [deadline]);
  return deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : 0;
}

function CopyButton({ text, disabled }: { text: string; disabled: boolean }) {
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(id);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Clipboard API can be blocked by page permissions policy; fall back.
      const area = document.createElement('textarea');
      area.value = text;
      area.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
      (ref.current?.parentElement ?? document.body).appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    setCopied(true);
  };

  return (
    <button ref={ref} type="button" className="btn ghost" onClick={copy} disabled={disabled}>
      {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />} {copied ? 'Copied' : 'Copy'}
    </button>
  );
}
