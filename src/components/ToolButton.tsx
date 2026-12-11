import type { ReactNode } from 'react';
import { Icon } from './Icon';

interface Props {
  icon: string;
  label: string;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  shortcut?: string;
  testId?: string;
  children?: ReactNode;
  /** Keep focus/selection in the editor when clicking. */
  preserveFocus?: boolean;
}

export function ToolButton({ icon, label, onClick, pressed, disabled, shortcut, testId, children, preserveFocus = true }: Props) {
  const title = shortcut ? `${label} (${shortcut})` : label;
  return (
    <button
      type="button"
      className={`gm-tool${pressed ? ' is-on' : ''}`}
      aria-label={label}
      title={title}
      aria-pressed={pressed === undefined ? undefined : pressed}
      aria-keyshortcuts={shortcut}
      disabled={disabled}
      data-testid={testId}
      onMouseDown={preserveFocus ? (e) => e.preventDefault() : undefined}
      onClick={onClick}
    >
      <Icon name={icon} />
      {children}
    </button>
  );
}

export function Sep() {
  return <span className="gm-sep" role="separator" aria-orientation="vertical" />;
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD = isMac ? '⌘' : 'Ctrl+';
