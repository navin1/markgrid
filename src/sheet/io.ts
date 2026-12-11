// Spreadsheet import/export entry points (run in a Web Worker when available).

import { type CsvOptions, parseCsv, serializeCsv } from './csv';
import { type Sheet, type Workbook, countWorkbookCells, createSheet, displayValue, hasValue, newId, usedRange } from './model';
import { readWithSheetJS } from './xls';
import { readXlsx, writeXlsx } from './xlsx';

export type SheetFormat = 'csv' | 'xls' | 'xlsx';

export interface SheetParseResult {
  wb: Workbook;
  format: SheetFormat;
  csv?: CsvOptions;
  warnings: string[];
  cellCount: number;
}

export function decodeText(bytes: Uint8Array): { text: string; warning?: string } {
  try {
    // ignoreBOM keeps a leading U+FEFF so callers can detect (and preserve) it.
    return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) };
  } catch {
    return {
      text: new TextDecoder('windows-1252').decode(bytes),
      warning: 'The file is not valid UTF-8; it was read as Windows-1252 (Western). Saving writes UTF-8.',
    };
  }
}

export function sheetFromRows(name: string, rows: string[][]): Sheet {
  const sheet = createSheet(name);
  let maxC = 0;
  sheet.rows = rows.map((row) => {
    if (row.length > maxC) maxC = row.length;
    const out: Sheet['rows'][number] = [];
    row.forEach((v, c) => {
      if (v !== '') out[c] = { v, u: true };
    });
    return out;
  });
  sheet.rowCount = Math.max(rows.length + 50, 100);
  sheet.colCount = Math.max(maxC + 4, 26);
  return sheet;
}

export function workbookFromCsv(text: string, sheetName = 'Sheet1'): { wb: Workbook; csv: CsvOptions; warnings: string[] } {
  const res = parseCsv(text);
  const sheet = sheetFromRows(sheetName, res.rows);
  return { wb: { sheets: [sheet] }, csv: { delimiter: res.delimiter, bom: res.bom, lineEnding: res.lineEnding }, warnings: res.warnings };
}

/** Values of a sheet as text rows from A1 to the last cell with a value. */
export function sheetToRows(sheet: Sheet): string[][] {
  const used = usedRange(sheet, true);
  if (!used) return [];
  const out: string[][] = [];
  for (let r = 0; r <= used.r1; r++) {
    const row = sheet.rows[r];
    const line: string[] = [];
    for (let c = 0; c <= used.c1; c++) {
      const cell = row?.[c];
      line.push(cell && hasValue(cell) ? displayValue(cell) : '');
    }
    out.push(line);
  }
  return out;
}

export function sheetToCsv(sheet: Sheet, opts: Partial<CsvOptions>): string {
  return serializeCsv(sheetToRows(sheet), opts);
}

function isZip(bytes: Uint8Array) {
  return bytes.length > 3 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

function isOle(bytes: Uint8Array) {
  return bytes.length > 7 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
}

export class UserFacingError extends Error {}

export async function parseSpreadsheet(name: string, buffer: ArrayBuffer): Promise<SheetParseResult> {
  const ext = name.toLowerCase().split('.').pop() as SheetFormat;
  const bytes = new Uint8Array(buffer);
  if (ext === 'csv') {
    const { text, warning } = decodeText(bytes);
    const base = name.replace(/\.[^.]+$/, '').slice(0, 31).replace(/[[\]:*?/\\]/g, '_') || 'Sheet1';
    const res = workbookFromCsv(text, base);
    const warnings = [...res.warnings];
    if (warning) warnings.unshift(warning);
    if (!text.trim()) warnings.unshift('The file is empty. You can start typing in the grid.');
    return { wb: res.wb, format: 'csv', csv: res.csv, warnings, cellCount: countWorkbookCells(res.wb) };
  }
  if (bytes.length === 0) throw new UserFacingError(`“${name}” is empty (0 bytes), so it is not a valid ${ext === 'xls' ? 'Excel 97–2003' : 'Excel'} workbook.`);

  if (ext === 'xlsx' || (ext === 'xls' && isZip(bytes))) {
    if (!isZip(bytes)) throw new UserFacingError(`“${name}” is not a valid .xlsx workbook (the file is not a ZIP package). It may be damaged or have the wrong extension.`);
    try {
      const res = await readXlsx(buffer);
      const warnings = ext === 'xls' ? ['This “.xls” file is actually an .xlsx workbook; it was opened as .xlsx.', ...res.warnings] : res.warnings;
      return { wb: res.wb, format: 'xlsx', warnings, cellCount: countWorkbookCells(res.wb) };
    } catch (e) {
      try {
        const res = readWithSheetJS(buffer, 'xlsx-fallback');
        return { wb: res.wb, format: 'xlsx', warnings: res.warnings, cellCount: countWorkbookCells(res.wb) };
      } catch {
        throw new UserFacingError(`“${name}” could not be read as an Excel workbook: ${(e as Error).message || 'unknown error'}.`);
      }
    }
  }
  if (ext === 'xls') {
    try {
      const res = readWithSheetJS(buffer, 'xls');
      if (!isOle(bytes)) res.warnings.unshift('This “.xls” file is not a binary Excel workbook (it may be HTML or text exported with an .xls name); its table data was imported.');
      return { wb: res.wb, format: 'xls', warnings: res.warnings, cellCount: countWorkbookCells(res.wb) };
    } catch (e) {
      throw new UserFacingError(`“${name}” could not be read as an Excel 97–2003 workbook: ${(e as Error).message || 'unknown error'}.`);
    }
  }
  throw new UserFacingError(`Unsupported file type “.${ext}”. GridMark opens .md, .csv, .xls and .xlsx files.`);
}

export { writeXlsx };

export function emptyWorkbook(): Workbook {
  return { sheets: [{ ...createSheet('Sheet1', 200, 26), id: newId('sheet') }] };
}
