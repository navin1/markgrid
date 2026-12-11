import { describe, expect, it } from 'vitest';
import { canRedo, canUndo, createHistory, pushHistory, redo, undo } from '../../src/sheet/history';
import {
  applyStyle,
  clearFormatting,
  clearValues,
  colLabel,
  createSheet,
  displayValue,
  editText,
  getCell,
  pasteValues,
  setCellText,
  usedRange,
} from '../../src/sheet/model';

describe('addressing', () => {
  it('labels columns like a spreadsheet', () => {
    expect([0, 25, 26, 27, 701, 702].map(colLabel)).toEqual(['A', 'Z', 'AA', 'AB', 'ZZ', 'AAA']);
  });
});

describe('cell editing (no formula engine)', () => {
  it('stores typed formulas as literal text and never evaluates them', () => {
    const s = setCellText(createSheet('S'), 0, 0, '=SUM(1,2)');
    expect(getCell(s, 0, 0)).toEqual({ v: '=SUM(1,2)', u: true });
    expect(displayValue(getCell(s, 0, 0))).toBe('=SUM(1,2)');
  });

  it('editing a formula cell replaces the formula with a literal value but keeps its style', () => {
    let s = createSheet('S');
    s = { ...s, rows: [[{ v: 5, f: 'A2+1', s: { bold: true }, x: { numFmt: '0.00' } }]] };
    expect(editText(getCell(s, 0, 0))).toBe('=A2+1');
    expect(displayValue(getCell(s, 0, 0))).toBe('5');
    s = setCellText(s, 0, 0, '7');
    expect(getCell(s, 0, 0)).toEqual({ v: '7', u: true, s: { bold: true }, x: { numFmt: '0.00' } });
  });

  it('shows formula text when no cached value exists', () => {
    expect(displayValue({ v: null, f: 'B1+1' })).toBe('=B1+1');
  });

  it('formats numbers, booleans and UTC dates without float noise', () => {
    expect(displayValue({ v: 0.1 + 0.2 })).toBe('0.3');
    expect(displayValue({ v: true })).toBe('TRUE');
    expect(displayValue({ v: new Date(Date.UTC(2024, 0, 15)) })).toBe('2024-01-15');
    expect(displayValue({ v: new Date(Date.UTC(2024, 0, 15, 13, 5)) })).toBe('2024-01-15 13:05:00');
  });
});

describe('formatting', () => {
  it('applies and clears colors on a range, row or column', () => {
    let s = setCellText(createSheet('S', 10, 5), 1, 1, 'x');
    s = applyStyle(s, { r0: 0, c0: 1, r1: 9, c1: 1 }, { fill: '#ffff00', color: '#c00000', bold: true });
    expect(getCell(s, 1, 1)?.s).toEqual({ fill: '#ffff00', color: '#c00000', bold: true });
    expect(getCell(s, 9, 1)?.s?.fill).toBe('#ffff00');
    s = applyStyle(s, { r0: 1, c0: 1, r1: 1, c1: 1 }, { fill: null });
    expect(getCell(s, 1, 1)?.s).toEqual({ color: '#c00000', bold: true });
    s = clearFormatting(s, { r0: 0, c0: 0, r1: 9, c1: 4 });
    expect(getCell(s, 1, 1)).toEqual({ v: 'x', u: true });
    expect(getCell(s, 9, 1)).toBeUndefined();
    expect(usedRange(s)).toEqual({ r0: 1, c0: 1, r1: 1, c1: 1 });
  });

  it('clearing formatting also neutralises managed attributes in the original Excel style', () => {
    let s = createSheet('S');
    s = { ...s, rows: [[{ v: 'a', s: { bold: true, fill: '#ff0000' }, x: { font: { bold: true, name: 'Arial' }, fill: { type: 'pattern' }, numFmt: '@' } }]] };
    s = clearFormatting(s, { r0: 0, c0: 0, r1: 0, c1: 0 });
    expect(getCell(s, 0, 0)).toEqual({ v: 'a', x: { font: { name: 'Arial' }, numFmt: '@' } });
  });

  it('clearValues keeps formatting', () => {
    let s = applyStyle(setCellText(createSheet('S'), 0, 0, 'v'), { r0: 0, c0: 0, r1: 0, c1: 0 }, { italic: true });
    s = clearValues(s, { r0: 0, c0: 0, r1: 0, c1: 0 });
    expect(getCell(s, 0, 0)).toEqual({ v: null, s: { italic: true } });
  });

  it('pastes a block of values', () => {
    const s = pasteValues(createSheet('S', 2, 2), 1, 1, [
      ['a', 'b', 'c'],
      ['d'],
    ]);
    expect(getCell(s, 1, 3)?.v).toBe('c');
    expect(getCell(s, 2, 1)?.v).toBe('d');
    expect(s.colCount).toBe(4);
    expect(s.rowCount).toBe(3);
  });

  it('only copies the rows that changed (structural sharing)', () => {
    const base = setCellText(setCellText(createSheet('S'), 0, 0, 'a'), 5, 0, 'b');
    const next = setCellText(base, 0, 0, 'c');
    expect(next.rows[5]).toBe(base.rows[5]);
    expect(next.rows[0]).not.toBe(base.rows[0]);
  });
});

describe('undo/redo history and dirty tracking', () => {
  it('undoes and redoes snapshots; a new edit clears redo', () => {
    let h = createHistory(1);
    h = pushHistory(h, 2);
    h = pushHistory(h, 3);
    h = undo(h);
    expect(h.present).toBe(2);
    expect(canRedo(h)).toBe(true);
    h = redo(h);
    expect(h.present).toBe(3);
    h = undo(undo(h));
    expect(h.present).toBe(1);
    expect(canUndo(h)).toBe(false);
    h = pushHistory(h, 4);
    expect(canRedo(h)).toBe(false);
  });

  it('is clean again after undoing back to the saved snapshot (reference comparison)', () => {
    const saved = setCellText(createSheet('S'), 0, 0, 'saved');
    let h = createHistory(saved);
    h = pushHistory(h, setCellText(h.present, 0, 0, 'edit'));
    expect(h.present !== saved).toBe(true); // dirty
    h = undo(h);
    expect(h.present === saved).toBe(true); // clean
  });

  it('caps history length', () => {
    let h = createHistory(0);
    for (let i = 1; i <= 10; i++) h = pushHistory(h, i, 5);
    expect(h.past).toEqual([5, 6, 7, 8, 9]);
  });

  it('ignores no-op pushes', () => {
    const h = createHistory('a');
    expect(pushHistory(h, 'a')).toBe(h);
  });
});
