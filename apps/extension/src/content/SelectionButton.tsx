import { MODE_META, type Mode } from '@glimpse/shared';
import { Logo } from '../ui/icons';

interface SelectionButtonProps {
  x: number;
  y: number;
  mode: Mode;
  onActivate: () => void;
}

export const SELECTION_BUTTON_SIZE = { width: 104, height: 32 };

/** Small floating pill shown next to a fresh text selection. */
export function SelectionButton({ x, y, mode, onActivate }: SelectionButtonProps) {
  return (
    <button
      type="button"
      className="sel-btn"
      style={{ left: x, top: y }}
      // Keep the page selection intact: a normal mousedown would clear it.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onActivate}
      title={`${MODE_META[mode].label} with Glimpse (Alt+Shift+G)`}
    >
      <Logo size={18} />
      <span>{MODE_META[mode].label}</span>
    </button>
  );
}
