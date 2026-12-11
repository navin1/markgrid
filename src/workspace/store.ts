import { create } from 'zustand';
import type { CsvOptions } from '../sheet/csv';
import { DEFAULT_CSV_OPTIONS } from '../sheet/csv';
import { type History, createHistory, pushHistory, redo as hRedo, undo as hUndo } from '../sheet/history';
import { type Sheet, type Workbook, createWorkbook, newId } from '../sheet/model';
import { type Theme, initialTheme } from '../shared/theme';

export type SheetSourceFormat = 'csv' | 'xls' | 'xlsx' | 'new';

interface BaseDoc {
  id: string;
  name: string;
  handle: FileSystemFileHandle | null;
  warnings: string[];
}

export interface MarkdownDoc extends BaseDoc {
  kind: 'markdown';
  markdown: string;
  saved: string;
  lineEnding: '\n' | '\r\n';
  bom: boolean;
  mode: 'visual' | 'raw';
  /** Incremented to make the visual editor reload from `markdown` (e.g. after raw edits). */
  revision: number;
}

export interface SheetDoc extends BaseDoc {
  kind: 'sheet';
  format: SheetSourceFormat;
  history: History<Workbook>;
  saved: Workbook;
  active: number;
  csv: CsvOptions;
  /** Set after the user acknowledged the .xls → .xlsx conversion notice. */
  xlsNoticeShown?: boolean;
}

export type Doc = MarkdownDoc | SheetDoc;

export interface StatusMessage {
  text: string;
  kind: 'info' | 'success' | 'error' | 'warning';
  at: number;
}

interface State {
  docs: Doc[];
  activeId: string | null;
  theme: Theme;
  status: StatusMessage | null;
  busy: string | null;

  addDoc(doc: Doc): void;
  closeDoc(id: string): void;
  setActive(id: string): void;
  updateDoc(id: string, patch: Partial<MarkdownDoc> | Partial<SheetDoc>): void;
  setMarkdown(id: string, markdown: string): void;
  commitWorkbook(id: string, next: Workbook, active?: number): void;
  setActiveSheet(id: string, index: number): void;
  undo(id: string): void;
  redo(id: string): void;
  markSaved(id: string, patch?: Partial<MarkdownDoc> | Partial<SheetDoc>): void;
  dismissWarning(id: string, index: number): void;
  setTheme(theme: Theme): void;
  setStatus(text: string, kind?: StatusMessage['kind']): void;
  setBusy(text: string | null): void;
}

export const useStore = create<State>()((set) => ({
  docs: [],
  activeId: null,
  theme: initialTheme(),
  status: null,
  busy: null,

  addDoc(doc) {
    set((s) => ({ docs: [...s.docs, doc], activeId: doc.id }));
  },
  closeDoc(id) {
    set((s) => {
      const idx = s.docs.findIndex((d) => d.id === id);
      const docs = s.docs.filter((d) => d.id !== id);
      let activeId = s.activeId;
      if (activeId === id) activeId = docs[Math.min(idx, docs.length - 1)]?.id ?? null;
      return { docs, activeId };
    });
  },
  setActive(id) {
    set({ activeId: id });
  },
  updateDoc(id, patch) {
    set((s) => ({ docs: s.docs.map((d) => (d.id === id ? ({ ...d, ...patch } as Doc) : d)) }));
  },
  setMarkdown(id, markdown) {
    set((s) => ({
      docs: s.docs.map((d) => (d.id === id && d.kind === 'markdown' && d.markdown !== markdown ? { ...d, markdown } : d)),
    }));
  },
  commitWorkbook(id, next, active) {
    set((s) => ({
      docs: s.docs.map((d) => {
        if (d.id !== id || d.kind !== 'sheet') return d;
        const history = pushHistory(d.history, next);
        const a = active ?? Math.min(d.active, next.sheets.length - 1);
        return { ...d, history, active: a };
      }),
    }));
  },
  setActiveSheet(id, index) {
    set((s) => ({ docs: s.docs.map((d) => (d.id === id && d.kind === 'sheet' ? { ...d, active: index } : d)) }));
  },
  undo(id) {
    set((s) => ({
      docs: s.docs.map((d) => {
        if (d.id !== id || d.kind !== 'sheet') return d;
        const history = hUndo(d.history);
        return { ...d, history, active: restoreActive(d, history.present) };
      }),
    }));
  },
  redo(id) {
    set((s) => ({
      docs: s.docs.map((d) => {
        if (d.id !== id || d.kind !== 'sheet') return d;
        const history = hRedo(d.history);
        return { ...d, history, active: restoreActive(d, history.present) };
      }),
    }));
  },
  markSaved(id, patch = {}) {
    set((s) => ({
      docs: s.docs.map((d) => {
        if (d.id !== id) return d;
        if (d.kind === 'markdown') return { ...d, ...(patch as Partial<MarkdownDoc>), saved: d.markdown };
        return { ...d, ...(patch as Partial<SheetDoc>), saved: d.history.present };
      }),
    }));
  },
  dismissWarning(id, index) {
    set((s) => ({ docs: s.docs.map((d) => (d.id === id ? ({ ...d, warnings: d.warnings.filter((_, i) => i !== index) } as Doc) : d)) }));
  },
  setTheme(theme) {
    set({ theme });
  },
  setStatus(text, kind = 'info') {
    set({ status: { text, kind, at: Date.now() } });
  },
  setBusy(text) {
    set({ busy: text });
  },
}));

/** Keep the same sheet selected across undo/redo when it still exists. */
function restoreActive(d: SheetDoc, wb: Workbook): number {
  const current = d.history.present.sheets[d.active]?.id;
  const idx = wb.sheets.findIndex((s) => s.id === current);
  return idx >= 0 ? idx : Math.min(d.active, wb.sheets.length - 1);
}

export const getState = () => useStore.getState();

export function isDirty(d: Doc): boolean {
  return d.kind === 'markdown' ? d.markdown !== d.saved : d.history.present !== d.saved;
}

export function isSheetDirty(d: SheetDoc, sheet: Sheet): boolean {
  if (d.history.present === d.saved) return false;
  const savedSheet = d.saved.sheets.find((s) => s.id === sheet.id);
  if (!savedSheet) return true;
  return savedSheet !== sheet;
}

export function activeDoc(): Doc | null {
  const s = getState();
  return s.docs.find((d) => d.id === s.activeId) ?? null;
}

export function newMarkdownDoc(init: Partial<MarkdownDoc> = {}): MarkdownDoc {
  const markdown = init.markdown ?? '';
  return {
    id: newId('doc'),
    kind: 'markdown',
    name: 'Untitled.md',
    handle: null,
    warnings: [],
    markdown,
    saved: init.saved ?? markdown,
    lineEnding: '\n',
    bom: false,
    mode: 'visual',
    revision: 0,
    ...init,
  };
}

export function newSheetDoc(init: Partial<SheetDoc> & { wb?: Workbook } = {}): SheetDoc {
  const wb = init.wb ?? createWorkbook();
  const { wb: _omit, ...rest } = init;
  void _omit;
  return {
    id: newId('doc'),
    kind: 'sheet',
    name: 'Untitled.xlsx',
    handle: null,
    warnings: [],
    format: 'new',
    history: createHistory(wb),
    saved: wb,
    active: 0,
    csv: { ...DEFAULT_CSV_OPTIONS },
    ...rest,
  };
}

export function uniqueUntitled(base: string, ext: string): string {
  const names = new Set(getState().docs.map((d) => d.name.toLowerCase()));
  let n = 1;
  let name = `${base}.${ext}`;
  while (names.has(name.toLowerCase())) name = `${base} ${++n}.${ext}`;
  return name;
}
