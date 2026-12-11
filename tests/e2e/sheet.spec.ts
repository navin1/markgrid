import type { Page } from '@playwright/test';
import ExcelJS from 'exceljs';
import { dropFiles, expect, fixtureBytes, lastSaved, openFixture, printed, savedFiles, test } from './fixtures';

const cell = (page: Page, addr: string) => page.locator(`.gm-cell[data-addr="${addr}"]`);
/** A cell that shows no value (it may still be rendered when selected). */
const expectEmpty = (page: Page, addr: string) => expect(cell(page, addr).filter({ hasText: /\S/ })).toHaveCount(0);

/** Move the active cell with the keyboard (Ctrl/Cmd+Home then arrows). */
async function goto(page: Page, addr: string) {
  const m = /^([A-Z]+)(\d+)$/.exec(addr)!;
  const col = m[1].split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  const row = Number(m[2]) - 1;
  await page.getByTestId('grid').focus();
  await page.keyboard.press('ControlOrMeta+Home');
  for (let i = 0; i < col; i++) await page.keyboard.press('ArrowRight');
  for (let i = 0; i < row; i++) await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId('cell-address')).toHaveText(addr);
}

async function loadXlsx(bytes: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  return wb;
}

test.describe('Spreadsheets', () => {
  test('new spreadsheet: edit cells with keyboard, format, color rows/columns, undo/redo, save .xlsx', async ({ workspace: page }) => {
    await page.getByTestId('welcome-new-sheet').click();
    await expect(page.getByTestId('sheet-view')).toBeVisible();
    await expect(page.locator('.gm-colhead').first()).toHaveText('A');
    await expect(page.locator('.gm-rowhead').first()).toHaveText('1');

    // Type to start editing; Tab moves right, Enter moves down
    await goto(page, 'A1');
    await page.keyboard.type('Name');
    await expect(page.getByTestId('cell-editor')).toBeVisible();
    await page.keyboard.press('Tab');
    await page.keyboard.type('Amount');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('cell-address')).toHaveText('B2');
    await page.keyboard.type('42');
    await page.keyboard.press('Enter');
    await goto(page, 'A2');
    await page.keyboard.type('Widget');
    await page.keyboard.press('Enter');
    // Escape cancels an edit
    await page.keyboard.type('discard me');
    await page.keyboard.press('Escape');
    await expectEmpty(page, 'A3');
    // Formulas are stored as literal text — never evaluated
    await page.keyboard.type('=1+2');
    await page.keyboard.press('Enter');
    await expect(cell(page, 'A3')).toHaveText('=1+2');

    await expect(cell(page, 'A1')).toHaveText('Name');
    await expect(cell(page, 'B1')).toHaveText('Amount');
    await expect(cell(page, 'B2')).toHaveText('42');

    // Bold + fill on the whole first row (row header click), red text on column B
    await page.locator('.gm-rowhead', { hasText: /^1$/ }).click();
    await page.getByTestId('sheet-bold').click();
    await page.getByTestId('sheet-fill').click();
    await page.getByTestId('sheet-fill-swatch-fff59d').click();
    await expect(cell(page, 'A1')).toHaveCSS('font-weight', '700');
    await expect(cell(page, 'A1')).toHaveCSS('background-color', 'rgb(255, 245, 157)');
    await page.locator('.gm-colhead', { hasText: /^B$/ }).click();
    await page.getByTestId('sheet-text-color').click();
    await page.getByTestId('sheet-text-color-hex').fill('#c00000');
    await page.getByTestId('sheet-text-color-apply').click();
    await expect(cell(page, 'B2')).toHaveCSS('color', 'rgb(192, 0, 0)');

    // Undo / redo the color
    await page.getByTestId('sheet-undo').click();
    await expect(cell(page, 'B2')).not.toHaveCSS('color', 'rgb(192, 0, 0)');
    await page.getByTestId('sheet-redo').click();
    await expect(cell(page, 'B2')).toHaveCSS('color', 'rgb(192, 0, 0)');
    // keyboard undo/redo
    await page.getByTestId('grid').focus();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(cell(page, 'B2')).not.toHaveCSS('color', 'rgb(192, 0, 0)');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(cell(page, 'B2')).toHaveCSS('color', 'rgb(192, 0, 0)');

    // Clear a color on a single cell
    await goto(page, 'B1');
    await page.getByTestId('sheet-text-color').click();
    await page.getByTestId('sheet-text-color-clear').click();

    await expect(page.getByTestId('dirty-indicator')).toBeVisible();
    await page.keyboard.press('ControlOrMeta+s');
    const saved = await lastSaved(page);
    expect(saved.name).toBe('Untitled.xlsx');
    const ws = (await loadXlsx(saved.bytes)).worksheets[0];
    expect(ws.getCell('A1').value).toBe('Name');
    expect(ws.getCell('B2').value).toBe(42);
    expect(ws.getCell('A3').value).toBe('=1+2');
    expect(ws.getCell('A1').font.bold).toBe(true);
    expect(ws.getCell('A1').fill).toMatchObject({ pattern: 'solid', fgColor: { argb: 'FFFFF59D' } });
    expect(ws.getCell('B2').font.color).toEqual({ argb: 'FFC00000' });
    expect(ws.getCell('B1').font.color).toBeUndefined();
    await expect(page.getByTestId('save-state')).toHaveText('✓ Saved');
  });

  test('row/column insert, delete and resize; sheet add, rename, duplicate, delete', async ({ workspace: page }) => {
    await page.getByTestId('welcome-new-sheet').click();
    await goto(page, 'A1');
    for (const v of ['r1', 'r2', 'r3']) {
      await page.keyboard.type(v);
      await page.keyboard.press('Enter');
    }
    await goto(page, 'A2');
    await page.getByTestId('row-above').click();
    await expect(cell(page, 'A3')).toHaveText('r2');
    await expectEmpty(page, 'A2');
    await page.getByTestId('row-delete').click();
    await expect(cell(page, 'A2')).toHaveText('r2');
    await page.getByTestId('col-left').click();
    await expect(cell(page, 'B2')).toHaveText('r2');
    await page.getByTestId('col-delete').click();
    await expect(cell(page, 'A2')).toHaveText('r2');
    await page.getByTestId('row-below').click();
    await expect(cell(page, 'A4')).toHaveText('r3');
    await page.getByTestId('col-right').click();
    await expect(page.getByTestId('cell-address')).toHaveText('B3');

    // accessible size control
    await goto(page, 'A1');
    await page.getByTestId('size').click();
    await page.getByLabel('Column width (px)').fill('180');
    await page.getByLabel('Row height (px)').fill('40');
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect(cell(page, 'A1')).toHaveCSS('width', '180px');
    await expect(cell(page, 'A1')).toHaveCSS('height', '40px');
    // drag-resize column B by 50px
    const head = page.locator('.gm-colhead', { hasText: /^B$/ });
    const box = (await head.boundingBox())!;
    await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width + 49, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect(head).toHaveCSS('width', '150px');

    // sheets
    await page.getByTestId('add-sheet').click();
    await expect(page.getByTestId('sheet-tab-1')).toContainText('Sheet2');
    await expect(page.getByTestId('sheet-tab-1')).toHaveAttribute('aria-selected', 'true');
    await page.getByTestId('sheet-menu').click();
    await page.getByTestId('sheet-rename').click();
    await page.getByLabel('Sheet name').fill('Bad/Name');
    await page.getByRole('button', { name: 'Rename' }).click();
    await expect(page.getByRole('alert')).toContainText('cannot contain');
    await page.getByLabel('Sheet name').fill('Summary');
    await page.getByRole('button', { name: 'Rename' }).click();
    await expect(page.getByTestId('sheet-tab-1')).toContainText('Summary');

    await page.getByTestId('sheet-tab-0').click();
    await page.getByTestId('sheet-menu').click();
    await page.getByTestId('sheet-duplicate').click();
    await expect(page.getByTestId('sheet-tab-1')).toContainText('Sheet1 (2)');
    await expect(cell(page, 'A2')).toHaveText('r2');

    // deleting a non-empty sheet asks for confirmation
    await page.getByTestId('sheet-menu').click();
    await page.getByTestId('sheet-delete').click();
    const dlg = page.getByTestId('dialog');
    await expect(dlg).toContainText('Delete “Sheet1 (2)”');
    await dlg.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.locator('[data-testid^="sheet-tab-"]')).toHaveCount(3);
    await page.getByTestId('sheet-menu').click();
    await page.getByTestId('sheet-delete').click();
    await page.getByTestId('dialog').getByRole('button', { name: 'Delete sheet' }).click();
    await expect(page.locator('[data-testid^="sheet-tab-"]')).toHaveCount(2);
    // empty sheet deletes without confirmation
    await page.getByTestId('sheet-tab-1').click();
    await page.getByTestId('sheet-menu').click();
    await page.getByTestId('sheet-delete').click();
    await expect(page.locator('[data-testid^="sheet-tab-"]')).toHaveCount(1);
    // undo restores it
    await page.getByTestId('sheet-undo').click();
    await expect(page.locator('[data-testid^="sheet-tab-"]')).toHaveCount(2);

    await page.getByTestId('save').click();
    const ws = (await loadXlsx((await lastSaved(page)).bytes)).worksheets;
    expect(ws.map((w) => w.name)).toEqual(['Sheet1', 'Summary']);
    expect(ws[0].getColumn(1).width).toBeCloseTo(25, 0);
    expect(ws[0].getRow(1).height).toBe(30);
  });

  test('open .xlsx: multiple sheets, cached formula values, styles, edits on inactive sheets are kept', async ({ workspace: page }) => {
    await openFixture(page, 'styled.xlsx');
    await expect(page.getByTestId('sheet-tab-0')).toContainText('Sales');
    await expect(page.locator('[data-testid^="sheet-tab-"]')).toHaveCount(3);
    await expect(cell(page, 'D2')).toHaveText('250');
    await expect(cell(page, 'D2')).toHaveClass(/has-formula/);
    await expect(cell(page, 'A1')).toHaveCSS('background-color', 'rgb(31, 78, 121)');
    await expect(cell(page, 'A1')).toHaveCSS('color', 'rgb(255, 255, 255)');
    await expect(cell(page, 'A2')).toHaveCSS('font-style', 'italic');
    await expect(cell(page, 'A6')).toHaveCSS('width', '309px'); // merged A6:C6 spans A(131)+B(89)+C(89)
    await expect(cell(page, 'B8')).toHaveText('#N/A');

    await goto(page, 'D2');
    await expect(page.getByTestId('cellbar-input')).toHaveValue('=B2+C2');
    await expect(page.locator('.gm-fnote')).toContainText('does not recalculate');

    // edit on sheet 2, switch away and back
    await page.getByTestId('sheet-tab-1').click();
    await expect(cell(page, 'A2')).toHaveText('alpha');
    await expect(cell(page, 'B5')).toHaveText('=B2*10'); // no cached value: formula text shown
    await goto(page, 'B2');
    await page.keyboard.type('5');
    await page.keyboard.press('Enter');
    await page.getByTestId('sheet-tab-0').click();
    await expect(page.getByTestId('sheet-tab-1').locator('.gm-dirty')).toBeVisible();
    await expect(page.getByTestId('sheet-tab-0').locator('.gm-dirty')).toHaveCount(0);
    await page.getByTestId('sheet-tab-1').click();
    await expect(cell(page, 'B2')).toHaveText('5');
    await expect(cell(page, 'B4')).toHaveText('101'); // cached value — not recalculated

    await page.getByTestId('save').click();
    const book = await loadXlsx((await lastSaved(page)).bytes);
    expect(book.worksheets.map((w) => w.name)).toEqual(['Sales', 'Notes & Data', 'Empty']);
    expect(book.getWorksheet('Notes & Data')!.getCell('B2').value).toBe(5);
    expect(book.getWorksheet('Notes & Data')!.getCell('B4').formula).toBe("'Notes & Data'!B2+Sales!B2");
    expect(book.getWorksheet('Sales')!.getCell('A1').fill).toMatchObject({ fgColor: { argb: 'FF1F4E79' } });
    expect(book.getWorksheet('Sales')!.getCell('D4').numFmt).toBe('#,##0.00');
  });

  test('CSV: open edge cases, warn that formatting is not stored, save values with BOM and RFC 4180 quoting', async ({ workspace: page }) => {
    await openFixture(page, 'edge.csv');
    await expect(cell(page, 'B2')).toHaveText('Hello, world');
    await expect(cell(page, 'B3')).toHaveText('He said "hi"');
    await expect(cell(page, 'B4')).toHaveText('line1\nline2');
    await expect(cell(page, 'B6')).toHaveText('ünïcode 😀 ✓');
    await expect(cell(page, 'D6')).toHaveText('extra');
    await expect(page.getByTestId('doc-warnings')).toContainText('different numbers of fields');
    await expect(page.getByTestId('csv-settings')).toContainText('Comma (,) · UTF-8 with BOM · CRLF');

    await goto(page, 'C2');
    await page.keyboard.type('11');
    await page.keyboard.press('Enter');
    await page.getByTestId('sheet-fill').click();
    await page.getByTestId('sheet-fill-swatch-c8e6c9').click();

    await page.keyboard.press('ControlOrMeta+s');
    const warn = page.getByTestId('csv-warning-dialog');
    await expect(warn).toContainText('Colors, bold/italic');
    await warn.getByRole('button', { name: 'Save CSV (values only)' }).click();
    const saved = await lastSaved(page);
    expect(saved.name).toBe('edge.csv');
    expect(saved.text).toBe(
      '﻿name,notes,amount,\r\nAlice,"Hello, world",11,\r\nBob,"He said ""hi""",,\r\nCarol,"line1\nline2",3.5,\r\nDan,,,\r\nÉmilie,ünïcode 😀 ✓,7,extra\r\nShort,,,\r\nTrail,x,1,\r\n',
    );

    // Choosing "Export as .xlsx" from the warning keeps formatting
    await page.keyboard.press('ControlOrMeta+s');
    await page.getByTestId('csv-warning-dialog').getByRole('button', { name: 'Export as .xlsx' }).click();
    await expect.poll(async () => (await savedFiles(page)).length).toBe(2);
    const x = await lastSaved(page);
    expect(x.name).toBe('edge.xlsx');
    const ws = (await loadXlsx(x.bytes)).worksheets[0];
    expect(ws.getCell('C3').fill).toMatchObject({ fgColor: { argb: 'FFC8E6C9' } });
    expect(ws.getCell('C2').value).toBe(11);
  });

  test('CSV export dialog states the scope and honors delimiter/BOM choices', async ({ workspace: page }) => {
    await openFixture(page, 'styled.xlsx');
    await page.getByTestId('export-menu').click();
    await page.getByTestId('export-csv').click();
    const dlg = page.getByTestId('csv-dialog');
    await expect(dlg).toContainText('active sheet “Sales” only');
    await expect(dlg).toContainText('2 other sheets are not included');
    await dlg.getByLabel('Delimiter').selectOption(';');
    await dlg.getByLabel('Include UTF-8 BOM').uncheck();
    await dlg.getByLabel('Line endings').selectOption('\n');
    await dlg.getByRole('button', { name: 'Export CSV' }).click();
    const out = await lastSaved(page);
    expect(out.name).toBe('styled - Sales.csv');
    expect(out.text.split('\n').slice(0, 3)).toEqual(['Region;Q1;Q2;Total', 'North;100;150;250', 'South;80;120.5;200.5']);
  });

  test('legacy .xls opens with a clear notice and saves as a new .xlsx', async ({ workspace: page }) => {
    await openFixture(page, 'legacy.xls');
    await expect(page.getByTestId('doc-warnings')).toContainText('Legacy .xls file');
    await expect(cell(page, 'B4')).toHaveText('42.5');
    await expect(cell(page, 'C2')).toHaveText('2024-01-15');
    await expect(page.locator('[data-testid^="sheet-tab-"]')).toHaveCount(2);
    await page.getByTestId('sheet-tab-1').click();
    await expect(cell(page, 'C1')).toHaveText('=B1+1');

    await page.keyboard.press('ControlOrMeta+s');
    const dlg = page.getByTestId('dialog');
    await expect(dlg).toContainText('saves edits as a new .xlsx workbook');
    await dlg.getByRole('button', { name: 'Continue as .xlsx' }).click();
    const saved = await lastSaved(page);
    expect(saved.name).toBe('legacy.xlsx');
    const book = await loadXlsx(saved.bytes);
    expect(book.getWorksheet('Budget')!.getCell('B4').formula).toBe('SUM(B2:B3)');
    await expect(page.getByTestId('doc-tab-0')).toContainText('legacy.xlsx');
    await expect(page.getByTestId('status')).toContainText('converted from .xls to .xlsx');
  });

  test('find bar highlights matches, navigates them and filters rows', async ({ workspace: page }) => {
    await openFixture(page, 'styled.xlsx');
    await page.getByTestId('grid').focus();
    await page.keyboard.press('ControlOrMeta+f');
    await page.getByTestId('find-input').fill('th');
    await expect(page.getByTestId('find-count')).toHaveText('1 of 2');
    await expect(page.locator('.gm-cell.is-match')).toHaveCount(2);
    await page.getByTestId('find-input').press('Enter');
    await expect(page.getByTestId('cell-address')).toHaveText('A3');
    await page.getByTestId('find-filter').check();
    await expect(page.locator('.gm-rowhead')).toHaveText(['1', '2', '3']);
    await page.getByTestId('find-input').fill('zzz');
    await expect(page.getByTestId('find-count')).toHaveText('No matches');
  });

  test('PDF export of a sheet prepares a styled, fit-to-width print layout', async ({ workspace: page }) => {
    await openFixture(page, 'styled.xlsx');
    await page.getByTestId('export-menu').click();
    await page.getByTestId('export-pdf').click();
    const dlg = page.getByTestId('pdf-dialog');
    await dlg.getByLabel('All 3 sheets').check();
    await dlg.getByLabel(/row and column headings/).check();
    await dlg.getByRole('button', { name: 'Open print dialog' }).click();
    await expect.poll(async () => (await printed(page)).length).toBe(1);
    const [p] = await printed(page);
    expect(p.page).toContain('size: landscape');
    expect(p.html).toContain('<h2>Sales</h2>');
    expect(p.html).toContain('<h2>Notes &amp; Data</h2>');
    expect(p.html).toContain('(empty sheet)');
    expect(p.html).toMatch(/background-color: rgb\(31, 78, 121\)/);
    expect(p.html).toMatch(/colspan="3"[^>]*>Merged A6:C6|Merged A6:C6/);
    expect(p.html).toContain('<th>A</th>');
    expect(p.text).toContain('450.5');
  });

  test('drag-and-drop opens several files at once', async ({ workspace: page }) => {
    await dropFiles(page, [
      { name: 'edge.csv', bytes: fixtureBytes('edge.csv'), type: 'text/csv' },
      { name: 'sample.md', bytes: fixtureBytes('sample.md'), type: 'text/markdown' },
    ]);
    await expect(page.getByTestId('doc-tab-0')).toContainText('edge.csv');
    await expect(page.getByTestId('doc-tab-1')).toContainText('sample.md');
    await expect(page.getByTestId('md-editor').locator('h1')).toHaveText('GridMark sample');
  });

  test('malformed and unsupported files show clear errors instead of crashing', async ({ workspace: page }) => {
    await openFixture(page, 'broken.xlsx');
    const err = page.getByTestId('error-dialog');
    await expect(err).toContainText('not a valid .xlsx workbook');
    await err.getByRole('button', { name: 'OK' }).click();
    await openFixture(page, 'notes.txt');
    await expect(page.getByTestId('dialog')).toContainText('can’t be opened');
    await page.getByTestId('dialog').getByRole('button', { name: 'OK' }).click();
    await openFixture(page, 'empty.csv');
    await expect(page.getByTestId('doc-warnings')).toContainText('The file is empty');
    expect(await savedFiles(page)).toEqual([]);
  });
});
