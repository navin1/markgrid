import type { Page } from '@playwright/test';
import { expect, lastSaved, openFixture, printed, test, fixtureBytes } from './fixtures';

/** Select the first occurrence of `text` inside the editor (ProseMirror follows DOM selection). */
async function selectText(page: Page, text: string) {
  await page.getByTestId('md-editor').focus();
  await page.evaluate((t) => {
    const root = document.querySelector('[data-testid="md-editor"]')!;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const i = n.textContent!.indexOf(t);
      if (i >= 0) {
        const r = document.createRange();
        r.setStart(n, i);
        r.setEnd(n, i + t.length);
        const sel = window.getSelection()!;
        sel.removeAllRanges();
        sel.addRange(r);
        return;
      }
    }
    throw new Error(`text not found: ${t}`);
  }, text);
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe(text);
}

test.describe('Markdown documents', () => {
  test('create a new document, format it, color and highlight text, save as .md', async ({ workspace: page }) => {
    await page.getByTestId('welcome-new-md').click();
    const editor = page.getByTestId('md-editor');
    await expect(editor).toBeVisible();
    await expect(page.getByTestId('doc-tab-0')).toContainText('Untitled.md');

    await editor.click();
    await page.getByTestId('block-type').selectOption('h1');
    await page.keyboard.type('Project notes');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Plain then ');
    await page.getByTestId('md-bold').click();
    await page.keyboard.type('bold');
    await page.getByTestId('md-bold').click();
    await page.keyboard.type(' and colored words');

    // select "colored" and apply a preset text color + highlight
    await selectText(page, 'colored');
    await page.getByTestId('md-text-color').click();
    await page.getByTestId('md-text-color-swatch-c00000').click();
    await page.getByTestId('md-highlight').click();
    await page.getByTestId('md-highlight-hex').fill('#fff59d');
    await page.getByTestId('md-highlight-apply').click();

    const span = editor.locator('span[style*="color"]');
    await expect(span).toHaveText('colored');
    await expect(span).toHaveCSS('color', 'rgb(192, 0, 0)');
    await expect(span).toHaveCSS('background-color', 'rgb(255, 245, 157)');
    await expect(page.getByTestId('dirty-indicator')).toBeVisible();
    await expect(page.getByTestId('save-state')).toHaveText('● Unsaved changes');

    await page.keyboard.press('ControlOrMeta+s');
    const saved = await lastSaved(page);
    expect(saved.name).toBe('Untitled.md');
    expect(saved.text).toBe('# Project notes\n\nPlain then **bold** and <span style="color: #c00000; background-color: #fff59d">colored</span> words\n');
    await expect(page.getByTestId('save-state')).toHaveText('✓ Saved');
    await expect(page.getByTestId('dirty-indicator')).toHaveCount(0);
    await expect(page.getByTestId('status')).toContainText('Saved Untitled.md');

    // clear highlight then color: spans disappear
    await selectText(page, 'colored');
    await page.getByTestId('md-highlight').click();
    await page.getByTestId('md-highlight-clear').click();
    await page.getByTestId('md-text-color').click();
    await page.getByTestId('md-text-color-clear').click();
    await expect(editor.locator('span[style]')).toHaveCount(0);
    await page.getByTestId('save').click();
    await expect.poll(async () => (await lastSaved(page)).text).toBe('# Project notes\n\nPlain then **bold** and colored words\n');
  });

  test('open a .md file: renders all syntax, raw mode round-trips edits, unchanged text is kept byte-for-byte', async ({ workspace: page }) => {
    await openFixture(page, 'sample.md');
    const editor = page.getByTestId('md-editor');
    await expect(editor.locator('h1')).toHaveText('GridMark sample');
    await expect(editor.locator('h2').first()).toHaveText('Lists');
    await expect(editor.locator('strong').first()).toHaveText('bold');
    await expect(editor.locator('s')).toHaveText('struck');
    await expect(editor.locator('a[href="https://example.com"]')).toHaveText('link');
    await expect(editor.locator('ul[data-type="taskList"] li')).toHaveCount(2);
    await expect(editor.locator('blockquote')).toContainText('A quote');
    await expect(editor.locator('pre code')).toContainText('const x = 1;');
    await expect(editor.locator('pre .hljs-keyword').first()).toHaveText('const'); // syntax highlighting
    await expect(editor.locator('table th')).toHaveCount(3);
    await expect(editor.locator('hr')).toHaveCount(1);
    await expect(editor.locator('span[style*="color"]').first()).toHaveCSS('color', 'rgb(192, 0, 0)');
    await expect(editor.getByText('title: Sample')).toHaveCount(0); // front matter not rendered

    // Raw mode shows the exact file content
    await page.getByTestId('mode-raw').click();
    const raw = page.getByTestId('md-raw');
    await expect(raw).toHaveValue(fixtureBytes('sample.md').toString('utf8'));
    await raw.fill((await raw.inputValue()).replace('Final paragraph.', 'Final paragraph, edited in raw mode.'));
    await page.getByTestId('mode-visual').click();
    await expect(editor.getByText('Final paragraph, edited in raw mode.')).toBeVisible();

    // A visual edit in one block keeps every other block exactly as written
    await editor.getByText('Final paragraph, edited in raw mode.').click();
    await page.keyboard.press('End');
    await page.keyboard.type(' Plus visual.');
    await page.keyboard.press('ControlOrMeta+s');
    const saved = await lastSaved(page);
    const expected = fixtureBytes('sample.md').toString('utf8').replace('Final paragraph.', 'Final paragraph, edited in raw mode. Plus visual.');
    expect(saved.text).toBe(expected);
  });

  test('toggle a task, insert a table and switch documents without losing edits', async ({ workspace: page }) => {
    await openFixture(page, 'sample.md');
    const editor = page.getByTestId('md-editor');
    await editor.locator('ul[data-type="taskList"] li').first().locator('input[type=checkbox]').check();
    await page.getByTestId('new-menu').click();
    await page.getByTestId('new-sheet').click();
    await expect(page.getByTestId('sheet-view')).toBeVisible();
    await page.getByTestId('doc-tab-0').click();
    await expect(editor.locator('ul[data-type="taskList"] li').first()).toHaveAttribute('data-checked', 'true');
    await editor.locator('p').last().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.getByTestId('md-table').click();
    await expect(editor.locator('table')).toHaveCount(2);
    await page.getByTestId('mode-raw').click();
    const raw = await page.getByTestId('md-raw').inputValue();
    expect(raw).toContain('- [x] todo');
    expect(raw).toMatch(/\|\s+\|\s+\|\s+\|\n\| -{3,} \| -{3,} \| -{3,} \|/);
  });

  test('export standalone HTML and PDF (print layout) with colors preserved', async ({ workspace: page }) => {
    await openFixture(page, 'sample.md');
    await page.getByTestId('export-menu').click();
    await page.getByTestId('export-html').click();
    const html = await lastSaved(page);
    expect(html.name).toBe('sample.html');
    expect(html.text).toMatch(/^<!DOCTYPE html>/);
    expect(html.text).toContain('<title>GridMark sample</title>');
    expect(html.text).toContain('<span style="color: #c00000">Red text</span>');
    expect(html.text).toContain('<span style="background-color: #fff59d">highlighted text</span>');
    expect(html.text).not.toMatch(/<script/i);

    await page.getByTestId('export-menu').click();
    await page.getByTestId('export-pdf').click();
    const dialog = page.getByTestId('pdf-dialog');
    await expect(dialog).toContainText('Save as PDF');
    await dialog.getByLabel('Landscape').check();
    await dialog.getByRole('button', { name: 'Open print dialog' }).click();
    await expect.poll(async () => (await printed(page)).length).toBe(1);
    const [p] = await printed(page);
    expect(p.page).toContain('size: landscape');
    expect(p.bodyClass).toContain('gm-printing');
    expect(p.cls).toBe('print-md'); // light by default, not the app's dark theme
    expect(p.html).toContain('<h1>GridMark sample</h1>');
    expect(p.html).toContain('<span style="color: #c00000">Red text</span>');
    expect(p.html).toContain('hljs-keyword');
    await expect(page.getByTestId('status')).toContainText('choose “Save as PDF”');
    // print layout is cleaned up afterwards
    await expect.poll(() => page.evaluate(() => document.getElementById('print-root')!.childElementCount)).toBe(0);
  });

  test('PDF in dark theme stays light unless the user opts in', async ({ workspace: page }) => {
    await page.getByTestId('theme-toggle').click();
    await openFixture(page, 'sample.md');
    await expect(page.getByTestId('md-editor').locator('h1')).toBeVisible();
    await page.keyboard.press('ControlOrMeta+p');
    await page.getByTestId('pdf-dialog').getByRole('button', { name: 'Open print dialog' }).click();
    await expect.poll(async () => (await printed(page)).length).toBe(1);
    expect((await printed(page))[0].cls).toBe('print-md');
    await page.keyboard.press('ControlOrMeta+p');
    await page.getByTestId('pdf-dialog').getByLabel('Keep dark background').check();
    await page.getByTestId('pdf-dialog').getByRole('button', { name: 'Open print dialog' }).click();
    await expect.poll(async () => (await printed(page)).length).toBe(2);
    expect((await printed(page))[1].cls).toBe('print-md print-dark');
  });

  test('unsafe HTML is not rendered or executed and the user is told', async ({ workspace: page }) => {
    await page.evaluate(() => ((window as unknown as { __alerted: boolean }).__alerted = false));
    page.on('dialog', () => {
      throw new Error('a JavaScript dialog was opened by imported content');
    });
    await openFixture(page, 'unsafe.md');
    const editor = page.getByTestId('md-editor');
    await expect(editor.locator('h1')).toHaveText('Unsafe');
    await expect(page.getByTestId('doc-warnings')).toContainText('<script>');
    await expect(editor.locator('script, iframe, [onerror]')).toHaveCount(0);
    await expect(editor.locator('a[href^="javascript"]')).toHaveCount(0);
    await expect(editor.locator('span[style]')).toHaveAttribute('style', /^color: (#ff0000|rgb\(255, 0, 0\));?$/);
  });

  test('empty .md opens with a notice and can be edited', async ({ workspace: page }) => {
    await openFixture(page, 'empty.md');
    await expect(page.getByTestId('doc-warnings')).toContainText('empty');
    await page.getByTestId('md-editor').click();
    await page.keyboard.type('Now has text');
    await page.getByTestId('save').click();
    expect((await lastSaved(page)).text).toBe('Now has text\n');
  });
});
