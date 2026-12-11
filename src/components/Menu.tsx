// Accessible menu button (WAI-ARIA menu pattern): arrow keys, Home/End, Escape, outside click.

import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { Icon } from './Icon';

export interface MenuItem {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  hint?: string;
  testId?: string;
}

export function MenuButton({ label, icon, items, className, testId }: { label: ReactNode; icon?: string; items: MenuItem[]; className?: string; testId?: string }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLUListElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    requestAnimationFrame(() => menu.current?.querySelector<HTMLElement>('[role=menuitem]:not([aria-disabled=true])')?.focus());
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const focusItem = (delta: number | 'first' | 'last') => {
    const els = Array.from(menu.current?.querySelectorAll<HTMLElement>('[role=menuitem]:not([aria-disabled=true])') ?? []);
    if (!els.length) return;
    const cur = els.indexOf(document.activeElement as HTMLElement);
    const next = delta === 'first' ? 0 : delta === 'last' ? els.length - 1 : (cur + delta + els.length) % els.length;
    els[next].focus();
  };

  const choose = (item: MenuItem) => {
    if (item.disabled) return;
    setOpen(false);
    btn.current?.focus();
    item.onSelect();
  };

  return (
    <div className={`gm-menu ${className ?? ''}`}>
      <button
        ref={btn}
        type="button"
        className="gm-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        data-testid={testId}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {icon && <Icon name={icon} />}
        <span>{label}</span>
        <Icon name="chevron" size={12} />
      </button>
      {open && (
        <ul
          ref={menu}
          id={id}
          role="menu"
          className="gm-menu-list"
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              focusItem(1);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              focusItem(-1);
            } else if (e.key === 'Home') {
              e.preventDefault();
              focusItem('first');
            } else if (e.key === 'End') {
              e.preventDefault();
              focusItem('last');
            } else if (e.key === 'Escape' || e.key === 'Tab') {
              e.preventDefault();
              setOpen(false);
              btn.current?.focus();
            }
          }}
        >
          {items.map((item) => (
            <li
              key={item.label}
              role="menuitem"
              tabIndex={-1}
              aria-disabled={item.disabled || undefined}
              data-testid={item.testId}
              onClick={() => choose(item)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  choose(item);
                }
              }}
            >
              <span>{item.label}</span>
              {item.hint && <span className="gm-menu-hint">{item.hint}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
