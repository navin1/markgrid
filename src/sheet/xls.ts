// Legacy .xls (BIFF) reading via SheetJS Community Edition. Also used as a fallback reader
// for .xlsx files ExcelJS cannot parse. SheetJS CE does not read cell colors/fonts from .xls,
// so only values, formulas (+cached results), number formats, sizes, merges and sheets are kept.

import * as XLSX from 'xlsx';
import { type Cell, type Range, type Sheet, type SheetExt, type Workbook, newId } from './model';
import type { ReadResult } from './xlsx';

export function readWithSheetJS(buffer: ArrayBuffer, origin: 'xls' | 'xlsx-fallback'): ReadResult {
  const book = XLSX.read(new Uint8Array(buffer), {
    type: 'array',
    cellFormula: true,
    cellDates: true,
    cellNF: true,
    cellStyles: true,
    cellHTML: false,
    sheetStubs: false,
  });
  const sheets: Sheet[] = [];
  let formulaWithoutValue = false;
  let fillsImported = false;
  book.SheetNames.forEach((name, si) => {
    const ws = book.Sheets[name];
    const rows: Sheet['rows'] = [];
    let maxR = -1;
    let maxC = -1;
    if (ws?.['!ref']) {
      const range = XLSX.utils.decode_range(ws['!ref']);
      for (let r = range.s.r; r <= range.e.r; r++) {
        for (let c = range.s.c; c <= range.e.c; c++) {
          const xc = ws[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
          if (!xc) continue;
          const cell: Cell = { v: null };
          switch (xc.t) {
            case 'n':
              cell.v = typeof xc.v === 'number' ? xc.v : Number(xc.v);
              break;
            case 'b':
              cell.v = !!xc.v;
              break;
            case 'd':
              // SheetJS 0.20 returns date cells as UTC instants, matching GridMark's model.
              cell.v = xc.v instanceof Date ? xc.v : null;
              break;
            case 'e':
              cell.v = xc.w ?? '#ERROR!';
              cell.err = true;
              break;
            case 's':
              cell.v = xc.v === undefined ? null : String(xc.v);
              break;
            default:
              cell.v = null;
          }
          if (xc.f) {
            cell.f = xc.f.replace(/^=/, '');
            // Writers that store no cached result leave an empty string; show the formula text instead.
            if (cell.v === '') cell.v = null;
            if (cell.v === null) formulaWithoutValue = true;
          }
          const x: Record<string, unknown> = {};
          if (xc.z && xc.z !== 'General') x.numFmt = String(xc.z);
          const st = xc.s as { patternType?: string; fgColor?: { rgb?: string } } | undefined;
          const fillRgb = st?.patternType === 'solid' ? st.fgColor?.rgb : undefined;
          if (fillRgb && /^[0-9a-f]{6}$/i.test(fillRgb)) {
            x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${fillRgb.toUpperCase()}` } };
            cell.s = { fill: `#${fillRgb.toLowerCase()}` };
            fillsImported = true;
          }
          if (Object.keys(x).length) cell.x = x;
          if (xc.l?.Target) cell.link = xc.l.Target;
          if (xc.c?.length) cell.note = xc.c.map((cm) => cm.t).join('\n');
          if (cell.v === null && !cell.f && !cell.note && !cell.x) continue;
          (rows[r] ??= [])[c] = cell;
          if (r > maxR) maxR = r;
          if (c > maxC) maxC = c;
        }
      }
    }
    const colWidths: Record<number, number> = {};
    const hiddenCols: number[] = [];
    (ws?.['!cols'] ?? []).forEach((col, c) => {
      if (!col) return;
      const px = col.wpx ?? (col.wch !== undefined ? Math.round(col.wch * 7 + 5) : undefined);
      if (px) colWidths[c] = Math.round(px);
      if (col.hidden) hiddenCols.push(c);
    });
    const rowHeights: Record<number, number> = {};
    const hiddenRows: number[] = [];
    (ws?.['!rows'] ?? []).forEach((row, r) => {
      if (!row) return;
      const px = row.hpx ?? (row.hpt !== undefined ? Math.round(row.hpt / 0.75) : undefined);
      if (px) rowHeights[r] = Math.round(px);
      if (row.hidden) hiddenRows.push(r);
    });
    const merges: Range[] = (ws?.['!merges'] ?? []).map((m) => ({ r0: m.s.r, c0: m.s.c, r1: m.e.r, c1: m.e.c }));
    const hidden = book.Workbook?.Sheets?.[si]?.Hidden;
    const ext: SheetExt = {
      state: hidden === 1 ? 'hidden' : hidden === 2 ? 'veryHidden' : undefined,
      hiddenCols: hiddenCols.length ? hiddenCols : undefined,
      hiddenRows: hiddenRows.length ? hiddenRows : undefined,
    };
    sheets.push({
      id: newId('sheet'),
      name: name.slice(0, 31),
      rows,
      rowCount: Math.max(maxR + 1 + 50, 100),
      colCount: Math.max(maxC + 1 + 4, 26),
      colWidths,
      rowHeights,
      merges,
      ext,
    });
  });
  if (!sheets.length) sheets.push({ id: newId('sheet'), name: 'Sheet1', rows: [], rowCount: 100, colCount: 26, colWidths: {}, rowHeights: {}, merges: [] });

  const warnings: string[] = [];
  if (origin === 'xls')
    warnings.push(
      `Legacy .xls file: values, formulas with their cached results, sheets, merged cells, column widths and number formats were imported${fillsImported ? ', plus solid cell fill colors' : ''}. Text colors, bold/italic/underline, fonts and borders cannot be read from .xls files and are not kept. Saving creates a new .xlsx file — the original .xls is not modified.`,
    );
  else
    warnings.push(
      'This .xlsx file could not be read with full formatting, so a compatibility reader was used: values and formulas were imported, but cell formatting was not.',
    );
  if (formulaWithoutValue)
    warnings.push('Some formulas have no stored result in the file. GridMark does not calculate formulas, so they are shown as formula text.');
  const wb: Workbook = { sheets };
  return { wb, warnings };
}
