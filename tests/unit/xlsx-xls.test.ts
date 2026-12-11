import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { parseSpreadsheet, sheetToCsv, writeXlsx } from '../../src/sheet/io';
import { applyStyle, displayValue, getCell, setCellText } from '../../src/sheet/model';
import { addSheet, deleteRows, insertRows, renameSheet } from '../../src/sheet/structure';

const fixture = (n: string) => {
  const b = readFileSync(new URL(`../fixtures/${n}`, import.meta.url));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

async function reopenWithExcelJS(buffer: ArrayBuffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  return wb;
}

describe('.xlsx reading', () => {
  it('reads all sheets with values, cached formula results and formulas', async () => {
    const res = await parseSpreadsheet('styled.xlsx', fixture('styled.xlsx'));
    expect(res.format).toBe('xlsx');
    expect(res.wb.sheets.map((s) => s.name)).toEqual(['Sales', 'Notes & Data', 'Empty']);
    const sales = res.wb.sheets[0];
    expect(getCell(sales, 1, 3)).toMatchObject({ v: 250, f: 'B2+C2' });
    expect(displayValue(getCell(sales, 3, 3))).toBe('450.5');
    const notes = res.wb.sheets[1];
    expect(getCell(notes, 3, 1)).toMatchObject({ v: 101, f: "'Notes & Data'!B2+Sales!B2" });
    // formula without a cached result is shown as formula text — no evaluation
    expect(displayValue(getCell(notes, 4, 1))).toBe('=B2*10');
    expect(getCell(notes, 2, 0)?.v).toBe('β “quoted”, comma');
    expect(getCell(notes, 3, 0)?.v).toBe('emoji 😀');
  });

  it('derives displayable styles (font color, fill, bold/italic/underline, alignment, wrap, theme colors)', async () => {
    const { wb } = await parseSpreadsheet('styled.xlsx', fixture('styled.xlsx'));
    const s = wb.sheets[0];
    expect(getCell(s, 0, 0)?.s).toMatchObject({ bold: true, color: '#ffffff', fill: '#1f4e79' });
    expect(getCell(s, 1, 0)?.s).toEqual({ italic: true, color: '#c00000' });
    expect(getCell(s, 1, 1)?.s).toEqual({ fill: '#fff59d' });
    expect(getCell(s, 2, 2)?.s).toEqual({ align: 'center', wrap: true });
    expect(getCell(s, 3, 0)?.s).toEqual({ bold: true, underline: true });
    // theme accent2 resolved from the workbook's own theme1.xml (ExcelJS writes the Office 2007 theme)
    expect(getCell(s, 2, 0)?.s?.color).toBe('#c0504d');
  });

  it('reads merges, column widths, hyperlinks, errors, rich text and dates', async () => {
    const res = await parseSpreadsheet('styled.xlsx', fixture('styled.xlsx'));
    const s = res.wb.sheets[0];
    expect(s.merges).toEqual([{ r0: 5, c0: 0, r1: 5, c1: 2 }]);
    expect(s.colWidths[0]).toBe(131);
    expect(getCell(s, 6, 0)).toMatchObject({ v: 'Docs', link: 'https://example.com/' });
    expect(getCell(s, 7, 0)?.v).toBe('Rich text');
    expect(getCell(s, 7, 1)).toMatchObject({ v: '#N/A', err: true });
    expect(displayValue(getCell(s, 7, 2))).toBe('2024-03-31');
    expect(res.warnings.join(' ')).toMatch(/rich text/);
  });

  it('reports a clear error for a non-workbook file and for empty workbooks', async () => {
    await expect(parseSpreadsheet('broken.xlsx', fixture('broken.xlsx'))).rejects.toThrow(/not a valid \.xlsx/);
    await expect(parseSpreadsheet('empty.xlsx', new ArrayBuffer(0))).rejects.toThrow(/empty/);
    await expect(parseSpreadsheet('notes.txt', fixture('notes.txt'))).rejects.toThrow(/Unsupported file type/);
  });
});

describe('.xlsx save and reopen', () => {
  it('preserves original styling, formulas, number formats, borders, merges and sheet settings on an unedited round trip', async () => {
    const { wb } = await parseSpreadsheet('styled.xlsx', fixture('styled.xlsx'));
    const { buffer, warnings } = await writeXlsx(wb);
    expect(warnings).toEqual([]);
    const book = await reopenWithExcelJS(buffer);
    const ws = book.getWorksheet('Sales')!;
    expect(ws.getCell('D2').formula).toBe('B2+C2');
    expect((ws.getCell('D2').value as ExcelJS.CellFormulaValue).result).toBe(250);
    expect(ws.getCell('A1').font).toMatchObject({ bold: true, color: { argb: 'FFFFFFFF' } });
    expect(ws.getCell('A1').fill).toMatchObject({ pattern: 'solid', fgColor: { argb: 'FF1F4E79' } });
    expect(ws.getCell('A3').font.color).toEqual({ theme: 5 }); // theme color kept as theme reference
    expect(ws.getCell('A4').font).toMatchObject({ name: 'Georgia', size: 13, bold: true, underline: true });
    expect(ws.getCell('D4').numFmt).toBe('#,##0.00');
    expect(ws.getCell('D4').border.bottom).toEqual({ style: 'double' });
    expect(ws.getCell('C3').alignment).toMatchObject({ horizontal: 'center', wrapText: true });
    expect(ws.getCell('A6').isMerged).toBe(true);
    expect(ws.getColumn(1).width).toBeCloseTo(18, 0);
    expect(ws.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 });
    expect(ws.properties.tabColor).toEqual({ argb: 'FF2563EB' });
    expect(ws.getCell('C8').value).toEqual(new Date(Date.UTC(2024, 2, 31)));
    expect(ws.getCell('A7').value).toEqual({ text: 'Docs', hyperlink: 'https://example.com/' });
    const wbXml = new TextDecoder().decode(unzipSync(new Uint8Array(buffer))['xl/workbook.xml']);
    expect(wbXml).toMatch(/<calcPr[^>]*fullCalcOnLoad="1"/);
  });

  it('writes edited font and fill colors and formatting that survive reopening in GridMark and ExcelJS', async () => {
    const { wb } = await parseSpreadsheet('styled.xlsx', fixture('styled.xlsx'));
    let s = wb.sheets[1];
    s = applyStyle(s, { r0: 1, c0: 0, r1: 2, c1: 1 }, { color: '#2dc26b', fill: '#bbdefb', italic: true, align: 'right' });
    s = applyStyle(s, { r0: 0, c0: 0, r1: 0, c1: 0 }, { bold: null, underline: true, wrap: true });
    s = setCellText(s, 1, 1, '42');
    const edited = { ...wb, sheets: [wb.sheets[0], s, wb.sheets[2]] };
    const { buffer } = await writeXlsx(edited);

    const book = await reopenWithExcelJS(buffer);
    const ws = book.getWorksheet('Notes & Data')!;
    expect(ws.getCell('A2').font).toMatchObject({ italic: true, color: { argb: 'FF2DC26B' } });
    expect(ws.getCell('B3').fill).toMatchObject({ type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFBBDEFB' } });
    expect(ws.getCell('A2').alignment).toMatchObject({ horizontal: 'right' });
    expect(ws.getCell('A1').font.bold).toBeFalsy();
    expect(ws.getCell('A1').font.underline).toBe(true);
    expect(ws.getCell('B2').value).toBe(42); // numeric text typed by the user is stored as a number

    const reopened = await parseSpreadsheet('out.xlsx', buffer);
    const rs = reopened.wb.sheets[1];
    expect(getCell(rs, 1, 0)?.s).toEqual({ italic: true, color: '#2dc26b', fill: '#bbdefb', align: 'right' });
    expect(getCell(rs, 0, 0)?.s).toEqual({ underline: true, wrap: true });
    // untouched formula kept with its cached value
    expect(getCell(rs, 3, 1)).toMatchObject({ f: "'Notes & Data'!B2+Sales!B2", v: 101 });
  });

  it('saves edited formula cells as literal values (no evaluation)', async () => {
    const { wb } = await parseSpreadsheet('styled.xlsx', fixture('styled.xlsx'));
    const s = setCellText(wb.sheets[0], 1, 3, '=B2*100');
    const { buffer } = await writeXlsx({ ...wb, sheets: [s, ...wb.sheets.slice(1)] });
    const ws = (await reopenWithExcelJS(buffer)).getWorksheet('Sales')!;
    expect(ws.getCell('D2').value).toBe('=B2*100');
    expect(ws.getCell('D2').formula).toBeFalsy();
  });

  it('keeps formulas consistent after structural edits, sheet rename and new sheets', async () => {
    const { wb } = await parseSpreadsheet('styled.xlsx', fixture('styled.xlsx'));
    let next = insertRows(wb, 0, 1, 1);
    next = renameSheet(next, 0, 'Sales 2024');
    next = addSheet(next).wb;
    const { buffer } = await writeXlsx(next);
    const book = await reopenWithExcelJS(buffer);
    expect(book.worksheets.map((w) => w.name)).toEqual(['Sales 2024', 'Notes & Data', 'Empty', 'Sheet4']);
    expect(book.getWorksheet('Sales 2024')!.getCell('D5').formula).toBe('SUM(D3:D4)');
    expect(book.getWorksheet('Notes & Data')!.getCell('B4').formula).toBe("'Notes & Data'!B2+'Sales 2024'!B3");
  });

  it('warns (and does not silently drop) when conditional features cannot be shifted after structural edits', async () => {
    const book = new ExcelJS.Workbook();
    const ws = book.addWorksheet('S');
    ws.getCell('A1').value = 1;
    ws.getCell('A2').value = 2;
    ws.addConditionalFormatting({ ref: 'A1:A2', rules: [{ type: 'cellIs', operator: 'greaterThan', formulae: ['1'], priority: 1, style: {} }] });
    const buf = (await book.xlsx.writeBuffer()) as ArrayBuffer;
    const { wb } = await parseSpreadsheet('cf.xlsx', buf);
    expect(wb.sheets[0].ext?.conditionalFormattings).toHaveLength(1);
    const unchanged = await writeXlsx(wb);
    expect(unchanged.warnings).toEqual([]);
    const changed = await writeXlsx(deleteRows(wb, 0, 0, 1));
    expect(changed.warnings.join(' ')).toMatch(/conditional formatting/);
  });

  it('exports an xlsx sheet to CSV using cached values', async () => {
    const { wb } = await parseSpreadsheet('styled.xlsx', fixture('styled.xlsx'));
    const csv = sheetToCsv(wb.sheets[1], { delimiter: ',', bom: false, lineEnding: '\n' });
    expect(csv).toBe('Name,Value\nalpha,1\n"β “quoted”, comma",2\nemoji 😀,101\nno cache,=B2*10\n');
  });

  it('converts a CSV workbook to xlsx with numbers typed as numbers and leading-zero text kept as text', async () => {
    const enc = new TextEncoder().encode('id,code,amount\n1,007,3.50\n');
    const res = await parseSpreadsheet('in.csv', enc.buffer as ArrayBuffer);
    const { buffer } = await writeXlsx(res.wb);
    const ws = (await reopenWithExcelJS(buffer)).worksheets[0];
    expect(ws.getCell('A2').value).toBe(1);
    expect(ws.getCell('B2').value).toBe('007');
    expect(ws.getCell('C2').value).toBe(3.5);
  });
});

describe('legacy .xls', () => {
  it('reads sheets, values, cached formula results, dates, merges, widths and fills', async () => {
    const res = await parseSpreadsheet('legacy.xls', fixture('legacy.xls'));
    expect(res.format).toBe('xls');
    expect(res.wb.sheets.map((s) => s.name)).toEqual(['Budget', 'Second Sheet']);
    const s = res.wb.sheets[0];
    expect(getCell(s, 3, 1)).toMatchObject({ v: 42.5, f: 'SUM(B2:B3)' });
    expect(displayValue(getCell(s, 1, 2))).toBe('2024-01-15');
    expect(getCell(s, 1, 2)?.x).toEqual({ numFmt: 'YYYY-MM-DD' });
    expect(getCell(s, 2, 0)?.v).toBe('Ink, black "XL"');
    expect(getCell(s, 4, 0)?.v).toBe('Émoji ✓ ünïcode');
    expect(s.merges).toEqual([{ r0: 6, c0: 0, r1: 6, c1: 2 }]);
    expect(s.colWidths[0]).toBe(144);
    expect(getCell(s, 0, 0)?.s).toEqual({ fill: '#ffff00' });
    const s2 = res.wb.sheets[1];
    expect(getCell(s2, 1, 0)).toMatchObject({ v: 25, f: 'Budget!B2*2' });
    expect(displayValue(getCell(s2, 0, 2))).toBe('=B1+1'); // no cached value → formula text, no evaluation
    expect(res.warnings.join(' ')).toMatch(/Legacy \.xls.*Text colors, bold.*not kept.*Saving creates a new \.xlsx/);
    expect(res.warnings.join(' ')).toMatch(/no stored result/);
  });

  it('converts .xls → .xlsx keeping data, sheets, formulas+cached values, merges and number formats', async () => {
    const res = await parseSpreadsheet('legacy.xls', fixture('legacy.xls'));
    const edited = { ...res.wb, sheets: [setCellText(res.wb.sheets[0], 5, 0, 'Edited after import'), res.wb.sheets[1]] };
    const { buffer } = await writeXlsx(edited);
    const book = await reopenWithExcelJS(buffer);
    expect(book.worksheets.map((w) => w.name)).toEqual(['Budget', 'Second Sheet']);
    const ws = book.getWorksheet('Budget')!;
    expect(ws.getCell('B4').formula).toBe('SUM(B2:B3)');
    expect((ws.getCell('B4').value as ExcelJS.CellFormulaValue).result).toBe(42.5);
    expect(ws.getCell('C2').value).toEqual(new Date(Date.UTC(2024, 0, 15)));
    expect(ws.getCell('C2').numFmt).toBe('YYYY-MM-DD');
    expect(ws.getCell('A6').value).toBe('Edited after import');
    expect(ws.getCell('A7').isMerged).toBe(true);
    expect(ws.getCell('A1').fill).toMatchObject({ fgColor: { argb: 'FFFFFF00' } });
    expect(book.getWorksheet('Second Sheet')!.getCell('A2').formula).toBe('Budget!B2*2');
    // And GridMark can reopen its own conversion.
    const again = await parseSpreadsheet('converted.xlsx', buffer);
    expect(getCell(again.wb.sheets[0], 3, 1)).toMatchObject({ v: 42.5, f: 'SUM(B2:B3)' });
  });

  it('exports an .xls sheet to CSV', async () => {
    const res = await parseSpreadsheet('legacy.xls', fixture('legacy.xls'));
    const csv = sheetToCsv(res.wb.sheets[0], { delimiter: ',', bom: false, lineEnding: '\n' });
    expect(csv.split('\n').slice(0, 5)).toEqual(['Item,Cost,Date', 'Paper,12.5,2024-01-15', '"Ink, black ""XL""",30,', 'Total,42.5,', 'Émoji ✓ ünïcode,,']);
  });

  it('reports an error for a corrupt .xls instead of crashing', async () => {
    const bad = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 1, 2, 3]).buffer;
    await expect(parseSpreadsheet('bad.xls', bad)).rejects.toThrow(/could not be read/);
  });
});
