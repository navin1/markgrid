// Core, framework-free spreadsheet model. All operations are immutable: they return new
// objects and share unchanged rows, so undo/redo history and dirty checks are cheap
// (reference comparison).

export type CellValue = string | number | boolean | Date | null;
export type HAlign = 'left' | 'center' | 'right';

/** Styling GridMark can display and edit. Colors are `#rrggbb`. */
export interface CellStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: string;
  fill?: string;
  align?: HAlign;
  wrap?: boolean;
}

export interface Cell {
  /** Value (for formula cells: the cached result, possibly null). */
  v: CellValue;
  /** Original formula without leading '='. Present only while the cell is untouched. */
  f?: string;
  /** True when `v` is an Excel error value such as `#N/A`. */
  err?: boolean;
  /** True when `v` is text typed by the user or imported from CSV (numeric text may be stored as a number in .xlsx). */
  u?: boolean;
  s?: CellStyle;
  /** Opaque original ExcelJS style (number format, borders, fonts, …) kept for lossless round-trip. */
  x?: Record<string, unknown>;
  link?: string;
  note?: string;
}

export type Row = (Cell | undefined)[];

export interface Range {
  r0: number;
  c0: number;
  r1: number;
  c1: number;
}

/** Sheet-level data GridMark does not edit but carries through on save. */
export interface SheetExt {
  state?: string;
  properties?: Record<string, unknown>;
  views?: unknown[];
  pageSetup?: Record<string, unknown>;
  headerFooter?: Record<string, unknown>;
  autoFilter?: unknown;
  dataValidations?: Record<string, unknown>;
  conditionalFormattings?: unknown[];
  hiddenCols?: number[];
  hiddenRows?: number[];
}

export interface Sheet {
  id: string;
  name: string;
  rows: (Row | undefined)[];
  rowCount: number;
  colCount: number;
  /** Column widths in px, by 0-based index. */
  colWidths: Record<number, number>;
  /** Row heights in px, by 0-based index. */
  rowHeights: Record<number, number>;
  merges: Range[];
  ext?: SheetExt;
  /** Set once rows/columns were inserted/deleted (used to warn about non-shifted features). */
  structural?: boolean;
}

export interface WorkbookMeta {
  /** Theme palette used to resolve theme colors: [lt1, dk1, lt2, dk2, accent1..6, hlink, folHlink]. */
  themeColors?: string[];
  definedNames?: unknown;
}

export interface Workbook {
  sheets: Sheet[];
  meta?: WorkbookMeta;
}

export const DEFAULT_COL_WIDTH = 100;
export const DEFAULT_ROW_HEIGHT = 24;
export const MAX_ROWS = 1_048_576;
export const MAX_COLS = 16_384;

let idCounter = 0;
export function newId(prefix = 'id'): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createSheet(name: string, rows = 100, cols = 26): Sheet {
  return { id: newId('sheet'), name, rows: [], rowCount: rows, colCount: cols, colWidths: {}, rowHeights: {}, merges: [] };
}

export function createWorkbook(): Workbook {
  return { sheets: [createSheet('Sheet1', 200, 26)] };
}

// ---------- addressing ----------

export function colLabel(c: number): string {
  let n = c + 1;
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export function colIndex(label: string): number {
  let n = 0;
  for (const ch of label.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export function cellAddress(r: number, c: number): string {
  return `${colLabel(c)}${r + 1}`;
}

export function parseAddress(a: string): { r: number; c: number } | null {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(a.trim());
  if (!m) return null;
  return { r: Number(m[2]) - 1, c: colIndex(m[1]) };
}

export function rangeToA1(rg: Range): string {
  const a = cellAddress(rg.r0, rg.c0);
  const b = cellAddress(rg.r1, rg.c1);
  return a === b ? a : `${a}:${b}`;
}

export function parseRangeA1(s: string): Range | null {
  const [a, b] = s.split(':');
  const p = parseAddress(a);
  const q = b ? parseAddress(b) : p;
  if (!p || !q) return null;
  return normRange({ r0: p.r, c0: p.c, r1: q.r, c1: q.c });
}

export function normRange(rg: Range): Range {
  return {
    r0: Math.min(rg.r0, rg.r1),
    c0: Math.min(rg.c0, rg.c1),
    r1: Math.max(rg.r0, rg.r1),
    c1: Math.max(rg.c0, rg.c1),
  };
}

export function inRange(rg: Range, r: number, c: number): boolean {
  return r >= rg.r0 && r <= rg.r1 && c >= rg.c0 && c <= rg.c1;
}

// ---------- reading ----------

export function getCell(sheet: Sheet, r: number, c: number): Cell | undefined {
  return sheet.rows[r]?.[c];
}

export function isStyleEmpty(s?: CellStyle): boolean {
  if (!s) return true;
  return !s.bold && !s.italic && !s.underline && !s.color && !s.fill && !s.align && !s.wrap;
}

export function isCellEmpty(cell: Cell | undefined): boolean {
  if (!cell) return true;
  return (cell.v === null || cell.v === '') && !cell.f && isStyleEmpty(cell.s) && !cell.x && !cell.link && !cell.note;
}

export function hasValue(cell: Cell | undefined): boolean {
  return !!cell && ((cell.v !== null && cell.v !== '') || !!cell.f);
}

/** Bounding box of cells holding a value or any formatting; null if the sheet is empty. */
export function usedRange(sheet: Sheet, valuesOnly = false): Range | null {
  let r1 = -1;
  let c1 = -1;
  let r0 = Infinity;
  let c0 = Infinity;
  sheet.rows.forEach((row, r) => {
    if (!row) return;
    row.forEach((cell, c) => {
      if (valuesOnly ? !hasValue(cell) : isCellEmpty(cell)) return;
      if (r < r0) r0 = r;
      if (r > r1) r1 = r;
      if (c < c0) c0 = c;
      if (c > c1) c1 = c;
    });
  });
  if (r1 < 0) return null;
  return { r0, c0, r1, c1 };
}

export function countCells(sheet: Sheet): number {
  let n = 0;
  for (const row of sheet.rows) {
    if (!row) continue;
    for (const cell of row) if (cell && hasValue(cell)) n++;
  }
  return n;
}

export function countWorkbookCells(wb: Workbook): number {
  return wb.sheets.reduce((acc, s) => acc + countCells(s), 0);
}

export function sheetHasContent(sheet: Sheet): boolean {
  return usedRange(sheet) !== null;
}

export function sheetHasFormatting(sheet: Sheet): boolean {
  for (const row of sheet.rows) {
    if (!row) continue;
    for (const cell of row) if (cell && (!isStyleEmpty(cell.s) || cell.x)) return true;
  }
  return Object.keys(sheet.colWidths).length > 0 || Object.keys(sheet.rowHeights).length > 0 || sheet.merges.length > 0;
}

/** Text shown in the grid for a cell (no formula evaluation). */
export function displayValue(cell: Cell | undefined): string {
  if (!cell) return '';
  const v = cell.v;
  if (v === null || v === undefined) return cell.f ? `=${cell.f}` : '';
  if (typeof v === 'number') return formatNumber(v);
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (v instanceof Date) return formatDate(v);
  return String(v);
}

export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  if (Number.isInteger(n)) return String(n);
  return String(Number(n.toPrecision(15)));
}

/** Dates are stored as UTC instants (Excel serial dates have no timezone). */
export function formatDate(d: Date): string {
  if (Number.isNaN(d.getTime())) return '';
  const iso = d.toISOString();
  const date = iso.slice(0, 10);
  const time = iso.slice(11, 19);
  return time === '00:00:00' ? date : `${date} ${time}`;
}

/** Text placed in the cell editor when editing starts. */
export function editText(cell: Cell | undefined): string {
  if (!cell) return '';
  if (cell.f) return `=${cell.f}`;
  return displayValue(cell);
}

// ---------- low-level immutable helpers ----------

function cloneRows(sheet: Sheet): (Row | undefined)[] {
  return sheet.rows.slice();
}

function withCell(rows: (Row | undefined)[], r: number, c: number, cell: Cell | undefined): void {
  const row = rows[r] ? (rows[r] as Row).slice() : [];
  if (cell === undefined || isCellEmpty(cell)) {
    delete row[c];
  } else {
    row[c] = cell;
  }
  rows[r] = row;
}

/** Replace many cells at once. `fn` returns the new cell (or undefined to clear). */
export function mapCells(
  sheet: Sheet,
  range: Range,
  fn: (cell: Cell | undefined, r: number, c: number) => Cell | undefined,
): Sheet {
  const rows = cloneRows(sheet);
  for (let r = range.r0; r <= range.r1; r++) {
    const src = sheet.rows[r];
    let row: Row | undefined;
    for (let c = range.c0; c <= range.c1; c++) {
      const before = src?.[c];
      const after = fn(before, r, c);
      if (after === before) continue;
      if (!row) row = src ? src.slice() : [];
      if (after === undefined || isCellEmpty(after)) delete row[c];
      else row[c] = after;
    }
    if (row) rows[r] = row;
  }
  return {
    ...sheet,
    rows,
    rowCount: Math.max(sheet.rowCount, range.r1 + 1),
    colCount: Math.max(sheet.colCount, range.c1 + 1),
  };
}

// ---------- editing ----------

/** Commit text typed into a cell. Never evaluates formulas: `=…` is stored as literal text. */
export function setCellText(sheet: Sheet, r: number, c: number, text: string): Sheet {
  const rows = cloneRows(sheet);
  const prev = getCell(sheet, r, c);
  const next: Cell = { v: text === '' ? null : text, u: true };
  if (prev?.s) next.s = prev.s;
  if (prev?.x) next.x = prev.x;
  if (prev?.link) next.link = prev.link;
  if (prev?.note) next.note = prev.note;
  withCell(rows, r, c, next);
  return { ...sheet, rows, rowCount: Math.max(sheet.rowCount, r + 1), colCount: Math.max(sheet.colCount, c + 1) };
}

/** Paste a block of text values with top-left at (r, c). */
export function pasteValues(sheet: Sheet, r: number, c: number, values: string[][]): Sheet {
  if (!values.length) return sheet;
  const width = Math.max(...values.map((row) => row.length));
  const range = { r0: r, c0: c, r1: r + values.length - 1, c1: c + width - 1 };
  return mapCells(sheet, range, (cell, rr, cc) => {
    const text = values[rr - r]?.[cc - c] ?? '';
    const next: Cell = { v: text === '' ? null : text, u: true };
    if (cell?.s) next.s = cell.s;
    if (cell?.x) next.x = cell.x;
    return next;
  });
}

/** Clear values (keep formatting). */
export function clearValues(sheet: Sheet, range: Range): Sheet {
  return mapCells(sheet, range, (cell) => {
    if (!cell || !hasValue(cell)) return cell;
    const next: Cell = { v: null };
    if (cell.s) next.s = cell.s;
    if (cell.x) next.x = cell.x;
    return next;
  });
}

export type StylePatch = { [K in keyof CellStyle]?: CellStyle[K] | null };

/** Apply a style patch; `null` values remove that property. */
export function applyStyle(sheet: Sheet, range: Range, patch: StylePatch): Sheet {
  return mapCells(sheet, range, (cell) => {
    const s: CellStyle = { ...(cell?.s ?? {}) };
    for (const [k, v] of Object.entries(patch) as [keyof CellStyle, unknown][]) {
      if (v === null || v === undefined || v === false) delete s[k];
      else (s as Record<string, unknown>)[k] = v;
    }
    const base: Cell = cell ? { ...cell } : { v: null };
    if (isStyleEmpty(s)) delete base.s;
    else base.s = s;
    return base;
  });
}

/** Remove every GridMark-managed style from the range (original extra formatting is kept). */
export function clearFormatting(sheet: Sheet, range: Range): Sheet {
  return mapCells(sheet, range, (cell) => {
    if (!cell || (!cell.s && !cell.x)) return cell;
    const next = { ...cell };
    delete next.s;
    // Neutralise managed attributes inherited from the original style too.
    if (next.x) next.x = stripManagedStyle(next.x);
    return next;
  });
}

/** Remove managed attributes from an opaque ExcelJS style so they don't re-appear on save. */
export function stripManagedStyle(x: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...x };
  if (out.font && typeof out.font === 'object') {
    const f = { ...(out.font as Record<string, unknown>) };
    delete f.bold;
    delete f.italic;
    delete f.underline;
    delete f.color;
    out.font = f;
  }
  delete out.fill;
  if (out.alignment && typeof out.alignment === 'object') {
    const a = { ...(out.alignment as Record<string, unknown>) };
    delete a.horizontal;
    delete a.wrapText;
    out.alignment = a;
  }
  return out;
}

/** Common style of the active cell, used to show toolbar toggle state. */
export function styleAt(sheet: Sheet, r: number, c: number): CellStyle {
  return getCell(sheet, r, c)?.s ?? {};
}

export function setColWidth(sheet: Sheet, cols: number[], px: number): Sheet {
  const colWidths = { ...sheet.colWidths };
  for (const c of cols) colWidths[c] = Math.max(16, Math.min(2000, Math.round(px)));
  return { ...sheet, colWidths };
}

export function setRowHeight(sheet: Sheet, rows: number[], px: number): Sheet {
  const rowHeights = { ...sheet.rowHeights };
  for (const r of rows) rowHeights[r] = Math.max(12, Math.min(1000, Math.round(px)));
  return { ...sheet, rowHeights };
}

export function colWidth(sheet: Sheet, c: number): number {
  return sheet.colWidths[c] ?? DEFAULT_COL_WIDTH;
}

export function rowHeight(sheet: Sheet, r: number): number {
  return sheet.rowHeights[r] ?? DEFAULT_ROW_HEIGHT;
}

// ---------- structure helpers (shared with insert/delete in structure.ts) ----------

export function shiftRecord(rec: Record<number, number>, at: number, delta: number): Record<number, number> {
  const out: Record<number, number> = {};
  for (const [k, v] of Object.entries(rec)) {
    const i = Number(k);
    if (delta < 0 && i >= at && i < at - delta) continue; // deleted
    out[i >= at ? i + delta : i] = v;
  }
  return out;
}
