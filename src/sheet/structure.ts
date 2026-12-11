// Row/column insertion & deletion and sheet-level operations. These live at the workbook
// level because formulas on *other* sheets can reference the sheet being changed.

import { invalidateSheetInFormula, renameSheetInFormula, shiftFormula } from './formula';
import {
  type Cell,
  type Range,
  type Row,
  type Sheet,
  type Workbook,
  MAX_COLS,
  MAX_ROWS,
  createSheet,
  newId,
  shiftRecord,
} from './model';

type Axis = 'row' | 'col';

function mapFormulas(sheet: Sheet, fn: (f: string) => string): Sheet {
  let rows: (Row | undefined)[] | null = null;
  sheet.rows.forEach((row, r) => {
    if (!row) return;
    let newRow: Row | null = null;
    row.forEach((cell, c) => {
      if (!cell?.f) return;
      const f = fn(cell.f);
      if (f === cell.f) return;
      if (!newRow) newRow = row.slice();
      newRow[c] = { ...cell, f };
    });
    if (newRow) {
      if (!rows) rows = sheet.rows.slice();
      rows[r] = newRow;
    }
  });
  return rows ? { ...sheet, rows } : sheet;
}

function shiftIndexList(list: number[] | undefined, at: number, count: number): number[] | undefined {
  if (!list) return list;
  const out: number[] = [];
  for (const i of list) {
    if (count < 0 && i >= at && i < at - count) continue;
    out.push(i >= at ? i + count : i);
  }
  return out;
}

function shiftMerges(merges: Range[], axis: Axis, at: number, count: number): Range[] {
  const out: Range[] = [];
  for (const m of merges) {
    let lo = axis === 'row' ? m.r0 : m.c0;
    let hi = axis === 'row' ? m.r1 : m.c1;
    if (count > 0) {
      if (lo >= at) lo += count;
      if (hi >= at) hi += count;
    } else {
      const del = -count;
      if (lo >= at && hi < at + del) continue; // merge removed entirely
      lo = lo < at ? lo : lo >= at + del ? lo - del : at;
      hi = hi < at ? hi : hi >= at + del ? hi - del : at - 1;
      if (hi < lo) continue;
    }
    const next = axis === 'row' ? { ...m, r0: lo, r1: hi } : { ...m, c0: lo, c1: hi };
    if (next.r0 === next.r1 && next.c0 === next.c1) continue; // collapsed to a single cell
    out.push(next);
  }
  return out;
}

function spliceSheet(sheet: Sheet, axis: Axis, at: number, count: number): Sheet {
  let rows: (Row | undefined)[];
  if (axis === 'row') {
    rows = sheet.rows.slice();
    if (count > 0) rows.splice(at, 0, ...new Array<Row | undefined>(count));
    else rows.splice(at, -count);
  } else {
    rows = sheet.rows.map((row) => {
      if (!row || row.length <= at) return row;
      const r = row.slice();
      if (count > 0) r.splice(at, 0, ...new Array<Cell | undefined>(count));
      else r.splice(at, -count);
      return r;
    });
  }
  const ext = sheet.ext
    ? {
        ...sheet.ext,
        hiddenRows: axis === 'row' ? shiftIndexList(sheet.ext.hiddenRows, at, count) : sheet.ext.hiddenRows,
        hiddenCols: axis === 'col' ? shiftIndexList(sheet.ext.hiddenCols, at, count) : sheet.ext.hiddenCols,
      }
    : undefined;
  return {
    ...sheet,
    rows,
    rowCount: axis === 'row' ? Math.min(MAX_ROWS, Math.max(1, sheet.rowCount + count)) : sheet.rowCount,
    colCount: axis === 'col' ? Math.min(MAX_COLS, Math.max(1, sheet.colCount + count)) : sheet.colCount,
    rowHeights: axis === 'row' ? shiftRecord(sheet.rowHeights, at, count) : sheet.rowHeights,
    colWidths: axis === 'col' ? shiftRecord(sheet.colWidths, at, count) : sheet.colWidths,
    merges: shiftMerges(sheet.merges, axis, at, count),
    ext,
    structural: true,
  };
}

function structural(wb: Workbook, sheetIndex: number, axis: Axis, at: number, count: number): Workbook {
  const target = wb.sheets[sheetIndex];
  if (!target || count === 0) return wb;
  const sheets = wb.sheets.map((s, i) => {
    let next = mapFormulas(s, (f) => shiftFormula(f, s.name, target.name, axis, at, count));
    if (i === sheetIndex) next = spliceSheet(next, axis, at, count);
    return next;
  });
  return { ...wb, sheets };
}

export const insertRows = (wb: Workbook, si: number, at: number, count = 1) => structural(wb, si, 'row', at, count);
export const deleteRows = (wb: Workbook, si: number, at: number, count = 1) => structural(wb, si, 'row', at, -count);
export const insertCols = (wb: Workbook, si: number, at: number, count = 1) => structural(wb, si, 'col', at, count);
export const deleteCols = (wb: Workbook, si: number, at: number, count = 1) => structural(wb, si, 'col', at, -count);

export function replaceSheet(wb: Workbook, si: number, sheet: Sheet): Workbook {
  if (wb.sheets[si] === sheet) return wb;
  const sheets = wb.sheets.slice();
  sheets[si] = sheet;
  return { ...wb, sheets };
}

// ---------- sheets ----------

const INVALID_SHEET_CHARS = /[[\]:*?/\\]/;

/** Returns an error message, or null when the name is valid. */
export function validateSheetName(wb: Workbook, name: string, exceptIndex = -1): string | null {
  const n = name.trim();
  if (!n) return 'Sheet name cannot be empty.';
  if (n.length > 31) return 'Sheet name must be 31 characters or fewer.';
  if (INVALID_SHEET_CHARS.test(n)) return 'Sheet name cannot contain [ ] : * ? / \\';
  if (n.startsWith("'") || n.endsWith("'")) return 'Sheet name cannot start or end with an apostrophe.';
  if (wb.sheets.some((s, i) => i !== exceptIndex && s.name.toLowerCase() === n.toLowerCase()))
    return `A sheet named “${n}” already exists.`;
  return null;
}

export function uniqueSheetName(wb: Workbook, base: string): string {
  const taken = new Set(wb.sheets.map((s) => s.name.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let i = 2; ; i++) {
    const suffix = ` (${i})`;
    const cand = base.slice(0, 31 - suffix.length) + suffix;
    if (!taken.has(cand.toLowerCase())) return cand;
  }
}

export function addSheet(wb: Workbook, at = wb.sheets.length): { wb: Workbook; index: number } {
  let i = wb.sheets.length + 1;
  let name = `Sheet${i}`;
  const taken = new Set(wb.sheets.map((s) => s.name.toLowerCase()));
  while (taken.has(name.toLowerCase())) name = `Sheet${++i}`;
  const sheets = wb.sheets.slice();
  sheets.splice(at, 0, createSheet(name, 100, 26));
  return { wb: { ...wb, sheets }, index: at };
}

export function renameSheet(wb: Workbook, si: number, name: string): Workbook {
  const old = wb.sheets[si];
  const newName = name.trim();
  const err = validateSheetName(wb, newName, si);
  if (err) throw new Error(err);
  if (old.name === newName) return wb;
  const sheets = wb.sheets.map((s, i) => {
    const next = mapFormulas(s, (f) => renameSheetInFormula(f, s.name, old.name, newName));
    return i === si ? { ...next, name: newName } : next;
  });
  return { ...wb, sheets };
}

export function duplicateSheet(wb: Workbook, si: number): { wb: Workbook; index: number } {
  const src = wb.sheets[si];
  const name = uniqueSheetName(wb, src.name.replace(/ \(\d+\)$/, ''));
  // Cells are immutable, so sharing row arrays is safe.
  const copy: Sheet = { ...src, id: newId('sheet'), name, rows: src.rows.slice(), merges: src.merges.slice() };
  const sheets = wb.sheets.slice();
  sheets.splice(si + 1, 0, copy);
  return { wb: { ...wb, sheets }, index: si + 1 };
}

export function deleteSheet(wb: Workbook, si: number): Workbook {
  if (wb.sheets.length <= 1) throw new Error('A workbook must contain at least one sheet.');
  const removed = wb.sheets[si];
  const sheets = wb.sheets
    .filter((_, i) => i !== si)
    .map((s) => mapFormulas(s, (f) => invalidateSheetInFormula(f, s.name, removed.name)));
  return { ...wb, sheets };
}
