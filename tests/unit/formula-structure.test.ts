import { describe, expect, it } from 'vitest';
import { invalidateSheetInFormula, renameSheetInFormula, shiftFormula } from '../../src/sheet/formula';
import { type Workbook, createSheet, getCell, setCellText } from '../../src/sheet/model';
import {
  addSheet,
  deleteCols,
  deleteRows,
  deleteSheet,
  duplicateSheet,
  insertCols,
  insertRows,
  renameSheet,
  validateSheetName,
} from '../../src/sheet/structure';

describe('formula reference shifting (no evaluation)', () => {
  it('shifts rows below an insertion point, including absolute refs, and expands spanning ranges', () => {
    expect(shiftFormula('A1+A5+$B$7', 'S', 'S', 'row', 2, 3)).toBe('A1+A8+$B$10');
    expect(shiftFormula('SUM(A1:A10)', 'S', 'S', 'row', 4, 2)).toBe('SUM(A1:A12)');
  });

  it('returns #REF! for deleted single references and shrinks ranges', () => {
    expect(shiftFormula('A3*2', 'S', 'S', 'row', 2, -1)).toBe('#REF!*2');
    expect(shiftFormula('SUM(A1:A10)', 'S', 'S', 'row', 2, -3)).toBe('SUM(A1:A7)');
    expect(shiftFormula('SUM(A3:A4)', 'S', 'S', 'row', 2, -2)).toBe('SUM(#REF!)');
  });

  it('shifts columns and whole-column ranges', () => {
    expect(shiftFormula('C1+SUM(B:D)', 'S', 'S', 'col', 1, 1)).toBe('D1+SUM(C:E)');
    expect(shiftFormula('C1', 'S', 'S', 'col', 0, -1)).toBe('B1');
  });

  it('ignores string literals, function names that look like refs, and other sheets', () => {
    expect(shiftFormula('LOG10(A2)&"A2"', 'S', 'S', 'row', 0, 1)).toBe('LOG10(A3)&"A2"');
    expect(shiftFormula('Other!A2+A2', 'S', 'S', 'row', 0, 1)).toBe('Other!A2+A3');
    expect(shiftFormula("'My Sheet'!A2+A2", 'Other', 'My Sheet', 'row', 0, 1)).toBe("'My Sheet'!A3+A2");
  });

  it('keeps untouched references byte-for-byte (case, spacing)', () => {
    expect(shiftFormula('sum( a1 , b2 )', 'S', 'S', 'row', 10, 1)).toBe('sum( a1 , b2 )');
  });

  it('renames sheet prefixes and quotes names when required', () => {
    expect(renameSheetInFormula('Data!A1+data!B2+A1', 'S', 'Data', 'My Data')).toBe("'My Data'!A1+'My Data'!B2+A1");
    expect(renameSheetInFormula("'It''s'!A1", 'S', "It's", 'Plain')).toBe('Plain!A1');
  });

  it('invalidates references to a deleted sheet', () => {
    expect(invalidateSheetInFormula('Gone!A1+B1', 'S', 'Gone')).toBe('#REF!+B1');
  });

  it('leaves external workbook references alone', () => {
    expect(shiftFormula('[1]S!A1+A1', 'S', 'S', 'row', 0, 1)).toBe('[1]S!A1+A2');
  });
});

function sample(): Workbook {
  let s1 = createSheet('Data', 20, 10);
  s1 = setCellText(s1, 0, 0, 'h');
  s1 = setCellText(s1, 1, 0, '1');
  s1 = setCellText(s1, 2, 0, '2');
  s1 = { ...s1, rows: s1.rows.slice() };
  s1.rows[3] = [{ v: 3, f: 'SUM(A2:A3)' }];
  s1 = { ...s1, colWidths: { 0: 150, 2: 60 }, rowHeights: { 2: 40 }, merges: [{ r0: 5, c0: 0, r1: 6, c1: 1 }] };
  const s2 = { ...createSheet('Summary', 10, 5), rows: [[{ v: 3, f: 'Data!A4' }]] };
  return { sheets: [s1, s2] };
}

describe('row/column operations', () => {
  it('inserts rows: moves cells, sizes, merges and updates formulas on all sheets', () => {
    const wb = insertRows(sample(), 0, 1, 2);
    const s = wb.sheets[0];
    expect(getCell(s, 1, 0)).toBeUndefined();
    expect(getCell(s, 3, 0)?.v).toBe('1');
    expect(getCell(s, 5, 0)).toEqual({ v: 3, f: 'SUM(A4:A5)' });
    expect(s.rowHeights).toEqual({ 4: 40 });
    expect(s.merges).toEqual([{ r0: 7, c0: 0, r1: 8, c1: 1 }]);
    expect(getCell(wb.sheets[1], 0, 0)?.f).toBe('Data!A6');
    expect(s.rowCount).toBe(22);
    expect(s.structural).toBe(true);
  });

  it('deletes rows and invalidates formulas that referenced them', () => {
    const wb = deleteRows(sample(), 0, 1, 2);
    const s = wb.sheets[0];
    expect(getCell(s, 1, 0)).toEqual({ v: 3, f: 'SUM(#REF!)' });
    expect(getCell(wb.sheets[1], 0, 0)?.f).toBe('Data!A2');
    expect(s.rowHeights).toEqual({});
  });

  it('inserts and deletes columns', () => {
    let wb = insertCols(sample(), 0, 0, 1);
    expect(getCell(wb.sheets[0], 3, 1)?.f).toBe('SUM(B2:B3)');
    expect(wb.sheets[0].colWidths).toEqual({ 1: 150, 3: 60 });
    expect(getCell(wb.sheets[1], 0, 0)?.f).toBe('Data!B4');
    wb = deleteCols(wb, 0, 0, 1);
    expect(getCell(wb.sheets[0], 3, 0)?.f).toBe('SUM(A2:A3)');
  });

  it('does not touch unchanged sheets (reference equality is preserved)', () => {
    const wb = sample();
    const extra = { ...createSheet('Plain'), rows: [[{ v: 1 }]] };
    const wb2 = { sheets: [...wb.sheets, extra] };
    const out = insertRows(wb2, 0, 0, 1);
    expect(out.sheets[2]).toBe(extra);
  });
});

describe('sheet operations', () => {
  it('adds uniquely named sheets', () => {
    const { wb, index } = addSheet(sample());
    expect(wb.sheets[index].name).toBe('Sheet3');
  });

  it('renames a sheet and rewrites references to it', () => {
    const wb = renameSheet(sample(), 0, 'Raw data');
    expect(wb.sheets[0].name).toBe('Raw data');
    expect(getCell(wb.sheets[1], 0, 0)?.f).toBe("'Raw data'!A4");
  });

  it('validates sheet names', () => {
    const wb = sample();
    expect(validateSheetName(wb, '')).toMatch(/empty/);
    expect(validateSheetName(wb, 'bad/name')).toMatch(/cannot contain/);
    expect(validateSheetName(wb, 'summary')).toMatch(/already exists/);
    expect(validateSheetName(wb, 'x'.repeat(32))).toMatch(/31/);
    expect(validateSheetName(wb, 'Data', 0)).toBeNull();
    expect(() => renameSheet(wb, 0, 'Summary')).toThrow(/already exists/);
  });

  it('duplicates a sheet independently', () => {
    const { wb, index } = duplicateSheet(sample(), 0);
    expect(wb.sheets[index].name).toBe('Data (2)');
    expect(wb.sheets[index].id).not.toBe(wb.sheets[0].id);
    const edited = setCellText(wb.sheets[index], 0, 0, 'changed');
    expect(getCell(wb.sheets[0], 0, 0)?.v).toBe('h');
    expect(getCell(edited, 0, 0)?.v).toBe('changed');
  });

  it('deletes a sheet, invalidating references, but never the last sheet', () => {
    const wb = deleteSheet(sample(), 0);
    expect(wb.sheets.map((s) => s.name)).toEqual(['Summary']);
    expect(getCell(wb.sheets[0], 0, 0)?.f).toBe('#REF!');
    expect(() => deleteSheet(wb, 0)).toThrow(/at least one/);
  });
});
