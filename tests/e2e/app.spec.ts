import { expect, lastSaved, openFixture, test } from './fixtures';
import type { Page } from '@playwright/test';

async function typeInNewMarkdown(page: Page, text: string) {
  await page.getByTestId('welcome-new-md').click();
  const editor = page.locator('.ProseMirror');
  await expect(editor).toBeVisible();
  await editor.click();
  await page.keyboard.type(text);
  await expect(page.getByTestId('dirty-indicator')).toBeVisible();
}

test.describe('Workspace shell', () => {
  test('manifest is least-privilege MV3 with icons and a strict CSP', async ({ workspace: page }) => {
    const m = await page.evaluate(() => chrome.runtime.getManifest());
    expect(m.manifest_version).toBe(3);
    expect(m.name).toBe('GridMark');
    expect(m.permissions?.sort()).toEqual(['contextMenus', 'storage']);
    expect(m.host_permissions ?? []).toEqual([]);
    expect(m.optional_host_permissions).toEqual(expect.arrayContaining(['https://*/*']));
    expect(m.icons).toEqual({ '16': 'icons/icon16.png', '48': 'icons/icon48.png', '128': 'icons/icon128.png' });
    const csp = (m.content_security_policy as { extension_pages: string }).extension_pages;
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toMatch(/unsafe-eval|unsafe-inline|wasm-unsafe-eval|https?:/);
    // Nothing is granted beyond the install-time permissions.
    const granted = await page.evaluate(() => chrome.permissions.getAll());
    expect(granted.origins ?? []).toEqual([]);
  });

  test('theme toggle switches light/dark and persists across reloads', async ({ workspace: page }) => {
    const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
    const start = await theme();
    await page.getByTestId('theme-toggle').click();
    const flipped = start === 'dark' ? 'light' : 'dark';
    await expect.poll(theme).toBe(flipped);
    await page.reload();
    await expect(page.getByTestId('welcome')).toBeVisible();
    await expect.poll(theme).toBe(flipped);
    await page.getByTestId('theme-toggle').click();
    await expect.poll(theme).toBe(start);
  });

  test('file access guide is visible and does not block the picker or drag-and-drop', async ({ workspace: page }) => {
    await expect(page.getByTestId('file-access-guide')).toBeVisible();
    await expect(page.getByTestId('welcome-open')).toBeEnabled();
    await openFixture(page, 'sample.md');
    await expect(page.locator('.ProseMirror')).toBeVisible();
    await page.getByRole('button', { name: 'Help with local files' }).click();
    const help = page.getByTestId('help-dialog');
    await expect(help).toBeVisible();
    // Playwright's Chromium has file-URL access off for unpacked extensions by default.
    await expect(page.getByTestId('file-access-state')).toContainText(/allowed/);
    await help.getByRole('button', { name: 'Close' }).click();
    await expect(help).toBeHidden();
  });

  test('closing a dirty document asks first: Cancel keeps it, Discard closes it', async ({ workspace: page }) => {
    await typeInNewMarkdown(page, 'Draft text');
    await page.getByTestId('close-tab-0').click();
    const dlg = page.getByTestId('discard-dialog');
    await expect(dlg).toBeVisible();
    await dlg.getByRole('button', { name: 'Cancel' }).click();
    await expect(dlg).toBeHidden();
    await expect(page.getByTestId('doc-tab-0')).toBeVisible();
    await expect(page.locator('.ProseMirror')).toContainText('Draft text');

    await page.getByTestId('close-tab-0').click();
    await dlg.getByRole('button', { name: 'Discard changes' }).click();
    await expect(page.getByTestId('doc-tabs')).toBeHidden();
    await expect(page.getByTestId('welcome')).toBeVisible();
  });

  test('Save from the discard dialog saves, then closes', async ({ workspace: page }) => {
    await typeInNewMarkdown(page, 'Keep me');
    await page.getByTestId('close-tab-0').click();
    await page.getByTestId('discard-dialog').getByRole('button', { name: 'Save', exact: true }).click();
    const f = await lastSaved(page);
    expect(f.name).toMatch(/\.md$/);
    expect(f.text).toContain('Keep me');
    await expect(page.getByTestId('welcome')).toBeVisible();
  });

  test('a cancelled save is not reported as success and the document stays dirty', async ({ workspace: page }) => {
    await typeInNewMarkdown(page, 'Unsaved');
    await page.evaluate(() => ((window as unknown as { __cancelNextSave: boolean }).__cancelNextSave = true));
    await page.keyboard.press('ControlOrMeta+s');
    await expect(page.getByTestId('save-state')).toContainText('Unsaved changes');
    await expect(page.getByTestId('status')).not.toContainText(/^Saved/);
    await expect(page.getByTestId('dirty-indicator')).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __saved: unknown[] }).__saved.length)).toBe(0);
    // A real save afterwards clears the dirty marker.
    await page.keyboard.press('ControlOrMeta+s');
    await lastSaved(page);
    await expect(page.getByTestId('dirty-indicator')).toBeHidden();
  });

  test('when showSaveFilePicker is unavailable, saving falls back to a download', async ({ workspace: page }) => {
    await page.evaluate(() => delete (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker);
    await typeInNewMarkdown(page, 'Download me');
    const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('ControlOrMeta+s')]);
    expect(download.suggestedFilename()).toMatch(/^Untitled.*\.md$/);
    const path = await download.path();
    const { readFileSync } = await import('node:fs');
    expect(readFileSync(path, 'utf8')).toContain('Download me');
    await expect(page.getByTestId('status')).toContainText(/download/i);
  });

  test('URL dialog rejects unsupported or unsafe URLs before asking for any permission', async ({ workspace: page }) => {
    await page.getByTestId('open-url').click();
    const dlg = page.getByTestId('url-dialog');
    const input = dlg.getByLabel(/File URL/);
    const ok = dlg.getByRole('button', { name: 'Allow & open' });
    for (const bad of ['javascript:alert(1)', 'ftp://example.com/a.csv', 'https://user:pw@example.com/a.csv', 'not a url']) {
      await input.fill(bad);
      await ok.click();
      await expect(dlg).toBeVisible();
      await expect(dlg.getByRole('alert')).not.toBeEmpty();
    }
    await dlg.getByRole('button', { name: 'Cancel' }).click();
    await expect(dlg).toBeHidden();
    const granted = await page.evaluate(() => chrome.permissions.getAll());
    expect(granted.origins ?? []).toEqual([]);
  });

  test('keyboard shortcuts: Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z undo and redo in a sheet', async ({ workspace: page }) => {
    await page.getByTestId('welcome-new-sheet').click();
    await page.getByTestId('grid').focus();
    await page.keyboard.type('one');
    await page.keyboard.press('Enter');
    const a1 = page.locator('.gm-cell[data-addr="A1"]');
    await expect(a1).toHaveText('one');
    await page.keyboard.press('ControlOrMeta+z');
    // Empty, unselected cells are not rendered at all.
    await expect(a1).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(a1).toHaveText('one');
  });

  test('a spreadsheet above 250,000 cells opens with a large-file warning', async ({ workspace: page }) => {
    // 62,600 rows x 4 columns = 250,400 cells.
    const rows = Array.from({ length: 62600 }, (_, i) => `${i},name ${i},"quoted, ${i}",${i * 1.5}`).join('\n');
    await page.getByTestId('file-input').setInputFiles({ name: 'big.csv', mimeType: 'text/csv', buffer: Buffer.from(rows) });
    await expect(page.locator('.gm-cell[data-addr="B1"]')).toHaveText('name 0', { timeout: 30000 });
    await expect(page.locator('.gm-cell[data-addr="C1"]')).toHaveText('quoted, 0');
    await expect(page.getByTestId('doc-warnings')).toContainText('250,400 cells');
    await expect(page.getByTestId('status')).toContainText('large file');
    await expect(page.getByTestId('busy')).toBeHidden();
  });

  test('a file above 25 MB asks before opening; cancelling opens nothing', async ({ workspace: page }) => {
    const big = Buffer.alloc(26 * 1024 * 1024, 0x61);
    await page.getByTestId('file-input').setInputFiles({ name: 'huge.md', mimeType: 'text/markdown', buffer: big });
    const dlg = page.getByTestId('dialog');
    await expect(dlg).toContainText('above the recommended 25 MB');
    await dlg.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByTestId('welcome')).toBeVisible();
    await expect(page.getByTestId('doc-tabs')).toBeHidden();
  });
});

test.describe('Popup', () => {
  test('popup actions open the workspace and are delivered to an existing tab', async ({ context, extensionId, errors }) => {
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(popup.getByRole('button', { name: 'New Spreadsheet' })).toBeVisible();

    // Invalid URL: error shown in the popup, nothing opened.
    await popup.locator('#url-input').fill('javascript:alert(1)');
    await popup.getByRole('button', { name: 'Open', exact: true }).click();
    await expect(popup.locator('#url-error')).toBeVisible();
    await expect(popup.locator('#url-error')).not.toBeEmpty();

    // First action creates a workspace tab.
    const [ws] = await Promise.all([context.waitForEvent('page'), popup.getByRole('button', { name: 'New Spreadsheet' }).click()]);
    await ws.waitForLoadState();
    await expect(ws.getByTestId('grid')).toBeVisible();
    await expect(ws.getByTestId('doc-tab-0')).toBeVisible();

    // Second action reuses that tab (handed over through chrome.storage.session).
    const popup2 = await context.newPage();
    await popup2.goto(`chrome-extension://${extensionId}/popup.html`);
    const pagesBefore = context.pages().filter((p) => p.url().includes('/workspace.html')).length;
    await popup2.getByRole('button', { name: 'New Markdown' }).click();
    await expect(ws.getByTestId('doc-tab-1')).toBeVisible();
    await expect(ws.locator('.ProseMirror')).toBeVisible();
    expect(context.pages().filter((p) => p.url().includes('/workspace.html')).length).toBe(pagesBefore);

    // Open File needs a user gesture in the workspace, so it shows a dialog there.
    const popup3 = await context.newPage();
    await popup3.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup3.getByRole('button', { name: 'Open File…' }).click();
    const dlg = ws.getByTestId('open-file-dialog');
    await expect(dlg).toBeVisible();
    await dlg.getByRole('button', { name: 'Cancel' }).click();

    // A valid URL from the popup arrives prefilled in the workspace's URL dialog.
    const popup4 = await context.newPage();
    await popup4.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup4.locator('#url-input').fill('https://example.com/data/report.csv');
    await popup4.getByRole('button', { name: 'Open', exact: true }).click();
    const urlDlg = ws.getByTestId('url-dialog');
    await expect(urlDlg).toBeVisible();
    await expect(urlDlg.getByLabel(/File URL/)).toHaveValue('https://example.com/data/report.csv');
    await urlDlg.getByRole('button', { name: 'Cancel' }).click();

    const csp = await ws.evaluate(() => (window as unknown as { __csp: string[] }).__csp);
    expect(csp).toEqual([]);
    expect(errors).toEqual([]);
  });
});
