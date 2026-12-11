// Color picker popover: preset swatches, custom hex (text + native color input), reset.

import { useEffect, useId, useRef, useState } from 'react';
import { normalizeHex } from '../sheet/colors';
import { Icon } from './Icon';

interface Props {
  label: string;
  icon: string;
  presets: string[];
  current?: string | null;
  onPick: (hex: string) => void;
  onClear: () => void;
  clearLabel: string;
  testId?: string;
  disabled?: boolean;
}

export function ColorPicker({ label, icon, presets, current, onPick, onClear, clearLabel, testId, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const [hex, setHex] = useState(current ?? '#c00000');
  const [error, setError] = useState<string | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    setHex(current ?? presets[3] ?? '#c00000');
    setError(null);
    const onDown = (e: MouseEvent) => {
      if (!pop.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    requestAnimationFrame(() => pop.current?.querySelector<HTMLElement>('button')?.focus());
    return () => document.removeEventListener('mousedown', onDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const close = () => {
    setOpen(false);
    btn.current?.focus();
  };
  const pick = (c: string) => {
    onPick(c);
    close();
  };
  const applyCustom = () => {
    const n = normalizeHex(hex);
    if (!n) {
      setError('Enter a hex color like #1f4e79');
      return;
    }
    pick(n);
  };

  return (
    <div className="gm-color" onKeyDown={(e) => e.key === 'Escape' && open && (e.stopPropagation(), close())}>
      <button
        ref={btn}
        type="button"
        className="gm-tool gm-color-btn"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        data-testid={testId}
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault() /* keep editor selection */}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name={icon} />
        <span className="gm-color-bar" style={{ background: current ?? 'transparent' }} />
      </button>
      {open && (
        <div ref={pop} id={id} role="dialog" aria-label={label} className="gm-color-pop" onMouseDown={(e) => e.target instanceof HTMLInputElement || e.preventDefault()}>
          <div className="gm-swatches" role="group" aria-label="Preset colors">
            {presets.map((c) => (
              <button
                key={c}
                type="button"
                className="gm-swatch"
                style={{ background: c }}
                aria-label={c}
                title={c}
                aria-pressed={current === c}
                data-testid={testId ? `${testId}-swatch-${c.slice(1)}` : undefined}
                onClick={() => pick(c)}
              />
            ))}
          </div>
          <div className="gm-color-custom">
            <label htmlFor={`${id}-hex`}>Custom</label>
            <input
              type="color"
              aria-label="Pick a custom color"
              value={normalizeHex(hex) ?? '#000000'}
              onChange={(e) => {
                setHex(e.target.value);
                setError(null);
              }}
            />
            <input
              id={`${id}-hex`}
              className="gm-hex"
              value={hex}
              maxLength={7}
              spellCheck={false}
              data-testid={testId ? `${testId}-hex` : undefined}
              aria-invalid={!!error}
              aria-describedby={error ? `${id}-err` : undefined}
              onChange={(e) => {
                setHex(e.target.value);
                setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  applyCustom();
                }
              }}
            />
            <button type="button" className="gm-btn" onClick={applyCustom} data-testid={testId ? `${testId}-apply` : undefined}>
              Apply
            </button>
          </div>
          {error && (
            <p id={`${id}-err`} className="gm-field-error" role="alert">
              {error}
            </p>
          )}
          <button
            type="button"
            className="gm-btn gm-color-reset"
            data-testid={testId ? `${testId}-clear` : undefined}
            onClick={() => {
              onClear();
              close();
            }}
          >
            <Icon name="clear" /> {clearLabel}
          </button>
        </div>
      )}
    </div>
  );
}
