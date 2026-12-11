// Sheet ⇄ text rows / CSV. Kept separate from io.ts so the UI bundle doesn't pull in ExcelJS.

import { type CsvOptions, parseCsv, serializeCsv } from './csv';
import { type Sheet, type Workbook, createSheet, displayValue, hasValue, usedRange } from './model';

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

