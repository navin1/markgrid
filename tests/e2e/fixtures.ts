import { type BrowserContext, type Page, test as base, chromium, expect } from '@playwright/test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const DIST = resolve(process.cwd(), 'dist');
export const fixturePath = (name: string) => resolve(process.cwd(), 'tests/fixtures', name);
export const fixtureBytes = (name: string) => readFileSync(fixturePath(name));

/**
 * Captures what the app writes through the File System Access API. The real save dialog is a
 * native OS window that automation cannot drive, so `showSaveFilePicker` is replaced by an
 * in-page fake that records the bytes. (The `<a download>` fallback is tested separately.)
 */
const SAVE_STUB = `
  window.__saved = [];
  window.__pickerNames = [];
  window.__printed = [];
  window.__csp = [];
  document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
  window.showSaveFilePicker = async (opts) => {
    const name = (opts && opts.suggestedName) || 'file';
    window.__pickerNames.push(name);
    if (window.__cancelNextSave) { window.__cancelNextSave = false; throw new DOMException('cancelled', 'AbortError'); }
    const handle = {
      kind: 'file',
      name,
      queryPermission: async () => 'granted',
      requestPermission: async () => 'granted',
      createWritable: async () => {
        const chunks = [];
        return {
          write: async (b) => chunks.push(b),
          close: async () => {
            const blob = new Blob(chunks);
            const buf = new Uint8Array(await blob.arrayBuffer());
            let bin = '';
            for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
            window.__saved.push({ name, base64: btoa(bin) });
          },
          abort: async () => {},
        };
      },
    };
    return handle;
  };
  // Stub the native print dialog: record the prepared print layout instead.
  window.print = () => {
    const root = document.getElementById('print-root');
    const page = document.getElementById('print-page-style');
    window.__printed.push({
      html: root ? root.innerHTML : '',
      text: root ? root.innerText : '',
      page: page ? page.textContent : '',
      bodyClass: document.body.className,
      cls: root ? root.className : '',
    });
  };
`;

export interface SavedFile {
  name: string;
  bytes: Buffer;
  text: string;
}

export const test = base.extend<{ context: BrowserContext; extensionId: string; workspace: Page; errors: string[] }>({
  // eslint-disable-next-line no-empty-pattern
  context: async ({}, use) => {
    const userDataDir = mkdtempSync(join(tmpdir(), 'gridmark-e2e-'));
    const context = await chromium.launchPersistentContext(userDataDir, {
      channel: 'chromium',
      headless: true,
      acceptDownloads: true,
      args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
    });
    await context.addInitScript({ content: SAVE_STUB });
    await use(context);
    await context.close();
  },
  extensionId: async ({ context }, use) => {
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent('serviceworker');
    await use(new URL(sw.url()).host);
  },
  errors: async ({ context }, use) => {
    const errors: string[] = [];
    context.on('page', (p) => trackErrors(p, errors));
    for (const p of context.pages()) trackErrors(p, errors);
    await use(errors);
  },
  workspace: async ({ context, extensionId, errors }, use) => {
    const page = await context.newPage();
    trackErrors(page, errors);
    await page.goto(`chrome-extension://${extensionId}/workspace.html`);
    await expect(page.getByTestId('welcome')).toBeVisible();
    await use(page);
    // No CSP violations or uncaught errors during the test.
    const csp = await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp).catch(() => []);
    expect(csp, 'CSP violations').toEqual([]);
    expect(errors, 'console errors / page errors').toEqual([]);
  },
});

const tracked = new WeakSet<Page>();
function trackErrors(page: Page, errors: string[]) {
  if (tracked.has(page)) return;
  tracked.add(page);
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
  });
}

export async function savedFiles(page: Page): Promise<SavedFile[]> {
  const raw = await page.evaluate(() => (window as unknown as { __saved: { name: string; base64: string }[] }).__saved);
  return raw.map((f) => {
    const bytes = Buffer.from(f.base64, 'base64');
    return { name: f.name, bytes, text: bytes.toString('utf8') };
  });
}

export async function lastSaved(page: Page): Promise<SavedFile> {
  await expect.poll(async () => (await savedFiles(page)).length).toBeGreaterThan(0);
  const all = await savedFiles(page);
  return all[all.length - 1];
}

export async function printed(page: Page) {
  return page.evaluate(() => (window as unknown as { __printed: { html: string; text: string; page: string; bodyClass: string; cls: string }[] }).__printed);
}

/** Open a fixture through the hidden file input (same code path as the file picker fallback). */
export async function openFixture(page: Page, name: string) {
  await page.getByTestId('file-input').setInputFiles(fixturePath(name));
}

/** Simulate dropping files onto the workspace window. */
export async function dropFiles(page: Page, files: { name: string; bytes: Buffer; type?: string }[]) {
  const payload = files.map((f) => ({ name: f.name, b64: f.bytes.toString('base64'), type: f.type ?? '' }));
  const dt = await page.evaluateHandle((items) => {
    const dt = new DataTransfer();
    for (const it of items) {
      const bin = atob(it.b64);
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      dt.items.add(new File([u8], it.name, { type: it.type }));
    }
    return dt;
  }, payload);
  await page.dispatchEvent('body', 'dragenter', { dataTransfer: dt });
  await page.dispatchEvent('body', 'dragover', { dataTransfer: dt });
  await page.dispatchEvent('body', 'drop', { dataTransfer: dt });
}

export { expect };
