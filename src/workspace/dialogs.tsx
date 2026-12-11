// Accessible modal dialogs built on the native <dialog> element (focus trapping, Escape to
// cancel, inert background). Used through a promise-based API.

import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { create } from 'zustand';

export type Field =
  | { type: 'select'; name: string; label: string; options: { value: string; label: string }[]; help?: string }
  | { type: 'radio'; name: string; label: string; options: { value: string; label: string; help?: string }[] }
  | { type: 'checkbox'; name: string; label: string; help?: string }
  | { type: 'text' | 'number' | 'url'; name: string; label: string; min?: number; max?: number; placeholder?: string; help?: string };

export interface DialogButton {
  label: string;
  value: string;
  variant?: 'primary' | 'danger' | 'default';
}

export interface DialogSpec {
  title: string;
  body?: ReactNode;
  fields?: Field[];
  values?: Record<string, string | boolean>;
  buttons: DialogButton[];
  /** Validate before closing with a non-cancel button; return an error message to block. */
  validate?: (button: string, values: Record<string, string | boolean>) => string | null;
  testId?: string;
}

export interface DialogResult {
  button: string | null;
  values: Record<string, string | boolean>;
}

interface DialogState {
  current: (DialogSpec & { resolve: (r: DialogResult) => void }) | null;
  queue: (DialogSpec & { resolve: (r: DialogResult) => void })[];
  open(spec: DialogSpec): Promise<DialogResult>;
  close(result: DialogResult): void;
}

const useDialogs = create<DialogState>()((set, get) => ({
  current: null,
  queue: [],
  open(spec) {
    return new Promise<DialogResult>((resolve) => {
      const entry = { ...spec, resolve };
      if (get().current) set((s) => ({ queue: [...s.queue, entry] }));
      else set({ current: entry });
    });
  },
  close(result) {
    const cur = get().current;
    cur?.resolve(result);
    const [next, ...queue] = get().queue;
    set({ current: next ?? null, queue });
  },
}));

export const openDialog = (spec: DialogSpec) => useDialogs.getState().open(spec);

export async function confirmDialog(title: string, body: ReactNode, confirmLabel = 'OK', danger = false): Promise<boolean> {
  const r = await openDialog({
    title,
    body,
    buttons: [
      { label: 'Cancel', value: 'cancel' },
      { label: confirmLabel, value: 'ok', variant: danger ? 'danger' : 'primary' },
    ],
  });
  return r.button === 'ok';
}

export async function promptDialog(
  title: string,
  label: string,
  value: string,
  opts: { validate?: (v: string) => string | null; type?: 'text' | 'number' | 'url'; confirmLabel?: string; body?: ReactNode; min?: number; max?: number } = {},
): Promise<string | null> {
  const r = await openDialog({
    title,
    body: opts.body,
    fields: [{ type: opts.type ?? 'text', name: 'value', label, min: opts.min, max: opts.max }],
    values: { value },
    buttons: [
      { label: 'Cancel', value: 'cancel' },
      { label: opts.confirmLabel ?? 'OK', value: 'ok', variant: 'primary' },
    ],
    validate: (b, v) => (b === 'ok' && opts.validate ? opts.validate(String(v.value ?? '')) : null),
  });
  return r.button === 'ok' ? String(r.values.value ?? '') : null;
}

export function DialogHost() {
  const current = useDialogs((s) => s.current);
  const close = useDialogs((s) => s.close);
  const ref = useRef<HTMLDialogElement>(null);
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const titleId = useId();
  const descId = useId();
  const restoreFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (current) {
      setValues({ ...(current.values ?? {}) });
      setError(null);
      restoreFocus.current = document.activeElement as HTMLElement | null;
      if (!el.open) el.showModal();
      // focus the first field, else the primary button
      requestAnimationFrame(() => {
        const target = el.querySelector<HTMLElement>('[data-autofocus]') ?? el.querySelector<HTMLElement>('button.primary, button.danger');
        target?.focus();
        if (target instanceof HTMLInputElement && target.type !== 'checkbox' && target.type !== 'radio') target.select();
      });
    } else if (el.open) {
      el.close();
      restoreFocus.current?.focus?.();
    }
  }, [current]);

  if (!current) return <dialog ref={ref} className="gm-dialog" aria-hidden="true" />;

  const finish = (button: string | null) => {
    if (button && button !== 'cancel' && current.validate) {
      const msg = current.validate(button, values);
      if (msg) {
        setError(msg);
        return;
      }
    }
    close({ button: button === 'cancel' ? null : button, values });
  };

  const setVal = (name: string, v: string | boolean) => {
    setValues((s) => ({ ...s, [name]: v }));
    setError(null);
  };

  const primary = current.buttons.find((b) => b.variant === 'primary' || b.variant === 'danger');

  return (
    <dialog
      ref={ref}
      className="gm-dialog"
      aria-labelledby={titleId}
      aria-describedby={current.body ? descId : undefined}
      data-testid={current.testId ?? 'dialog'}
      onCancel={(e) => {
        e.preventDefault();
        finish(null);
      }}
    >
      <form
        method="dialog"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          finish(primary?.value ?? 'ok');
        }}
      >
        <h2 id={titleId}>{current.title}</h2>
        {current.body && (
          <div id={descId} className="gm-dialog-body">
            {current.body}
          </div>
        )}
        {current.fields?.map((f, i) => (
          <FieldView key={f.name} field={f} value={values[f.name]} onChange={(v) => setVal(f.name, v)} autoFocus={i === 0} />
        ))}
        {error && (
          <p className="gm-dialog-error" role="alert">
            {error}
          </p>
        )}
        <div className="gm-dialog-buttons">
          {current.buttons.map((b) => (
            <button
              key={b.value}
              type={b === primary ? 'submit' : 'button'}
              className={b.variant ?? 'default'}
              onClick={b === primary ? undefined : () => finish(b.value)}
            >
              {b.label}
            </button>
          ))}
        </div>
      </form>
    </dialog>
  );
}

function FieldView({ field, value, onChange, autoFocus }: { field: Field; value: string | boolean | undefined; onChange: (v: string | boolean) => void; autoFocus: boolean }) {
  const id = useId();
  const helpId = useId();
  const af = autoFocus ? { 'data-autofocus': true } : {};
  if (field.type === 'checkbox') {
    return (
      <div className="gm-field gm-field-check">
        <input id={id} type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} aria-describedby={field.help ? helpId : undefined} {...af} />
        <label htmlFor={id}>{field.label}</label>
        {field.help && <p id={helpId} className="gm-help">{field.help}</p>}
      </div>
    );
  }
  if (field.type === 'radio') {
    return (
      <fieldset className="gm-field">
        <legend>{field.label}</legend>
        {field.options.map((o, i) => (
          <div key={o.value} className="gm-field-check">
            <input id={`${id}-${o.value}`} type="radio" name={field.name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} {...(autoFocus && i === 0 ? af : {})} />
            <label htmlFor={`${id}-${o.value}`}>{o.label}</label>
            {o.help && <p className="gm-help">{o.help}</p>}
          </div>
        ))}
      </fieldset>
    );
  }
  if (field.type === 'select') {
    return (
      <div className="gm-field">
        <label htmlFor={id}>{field.label}</label>
        <select id={id} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} aria-describedby={field.help ? helpId : undefined} {...af}>
          {field.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        {field.help && <p id={helpId} className="gm-help">{field.help}</p>}
      </div>
    );
  }
  return (
    <div className="gm-field">
      <label htmlFor={id}>{field.label}</label>
      <input
        id={id}
        type={field.type}
        value={String(value ?? '')}
        min={field.min}
        max={field.max}
        placeholder={field.placeholder}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        aria-describedby={field.help ? helpId : undefined}
        {...af}
      />
      {field.help && <p id={helpId} className="gm-help">{field.help}</p>}
    </div>
  );
}
