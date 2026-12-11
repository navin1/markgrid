# GridMark

A local-first Manifest V3 extension for Chrome and Edge. It views, edits, styles, saves and exports Markdown (`.md`), CSV (`.csv`) and Excel (`.xls`, `.xlsx`) files. Files never leave your device: there is no backend, no analytics and no remote code.

## Build and load

Requirements: Node.js 20+ and npm.

```sh
npm install
npm run build        # vite build, then scripts/verify-dist.mjs checks dist/
```

Then load it:

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and choose the `dist/` folder.

Everything the extension needs (manifest, icons, HTML, bundles) is emitted into `dist/`. No manual copying is needed.

Optional: to open `file://` links (for example from the right-click menu), open the extension's **Details** page and turn on **Allow access to file URLs**. Opening files through the file picker or by drag-and-drop always works without it.

### Scripts

| Command | What it does |
| --- | --- |
| `npm run build` | Production build into `dist/` and verification |
| `npm run verify` | Re-runs only the `dist/` verifier |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint (includes `no-eval` and `no-new-func`) |
| `npm test` | Vitest unit tests |
| `npm run test:e2e` | Playwright browser tests against the built `dist/` (run `npm run build` first) |
| `npm run check` | All of the above, in order |
| `npm run fixtures` | Regenerates the test fixtures in `tests/fixtures/` |
| `npm run icons` | Regenerates `public/icons/icon{16,48,128}.png` |

Before the first browser-test run, install Chromium for Playwright: `npx playwright install chromium`.

## Using it

- **Popup:** Open Workspace, New Markdown, New Spreadsheet, Open File…, and Open from URL. If a workspace tab is already open, the action is handed to it through `chrome.storage.session`; otherwise a new tab opens with the action in its query string. **Open File** shows a dialog in the workspace, because browsers only allow a file picker after a click on the page itself.
- **Workspace:** a tab per document, plus a status bar showing the format, encoding and save state.
  - Unsaved changes are tracked per document and per sheet.
  - Closing or reloading with unsaved changes asks first.
- **Shortcuts** (Ctrl on Windows and Linux, ⌘ on macOS):
  - Ctrl/⌘+S save, Ctrl/⌘+Shift+S save as, Ctrl/⌘+O open, Ctrl/⌘+P PDF.
  - Ctrl/⌘+Z undo, Ctrl/⌘+Shift+Z (or Ctrl/⌘+Y) redo, Ctrl/⌘+F find in a sheet.
- **Markdown:**
  - Visual (WYSIWYG) editing and a raw mode.
  - Supports headings, lists, nested task lists, tables, code blocks with highlighting, links, images, block quotes and front matter.
  - Text color and highlight: presets, custom hex, or reset.
- **Spreadsheets:**
  - Keyboard editing: Enter, Tab, Escape, arrow keys, F2.
  - Insert and delete rows and columns. Resize by dragging a header edge, or use the **Size** dialog for an accessible alternative.
  - Find and filter.
  - Formatting for cells, ranges, whole rows and whole columns: bold, italic, underline, alignment, wrap, text color and fill.
  - Undo and redo.
  - Sheets: add, rename, duplicate, and delete (asks first if the sheet is not empty).
- **Themes:** light and dark, remembered between sessions. Exports are always light: HTML exports and spreadsheet PDFs use the light document style, and Markdown PDFs are light unless you tick **Keep dark background**.

### Save and export

**Save** writes back to the file you opened when the browser supports the File System Access API. **Save As** and exports use `showSaveFilePicker`. Where that API is unavailable, the file is downloaded instead. A cancelled or failed save is never reported as saved, and the document stays marked as unsaved.

| Opened as | Save | Export |
| --- | --- | --- |
| `.md` | `.md` | `.md`, standalone `.html` (sanitized, with a restrictive CSP), `.pdf` |
| `.csv` | `.csv` (values only; warns first if formatting would be lost) | `.csv`, `.xlsx`, `.pdf` |
| `.xlsx` | `.xlsx` | `.xlsx`, `.csv` (active sheet only, stated in the dialog), `.pdf` |
| `.xls` | new `.xlsx` (with a notice) | `.xlsx`, `.csv` (active sheet), `.pdf` |

**PDF** builds a print layout and opens the browser's print dialog; choose **Save as PDF** as the destination. Options: portrait or landscape, fit to page width, and for workbooks, active sheet or all sheets.

## Permissions and security

- **Install-time permissions:** only `storage` (theme and action handover) and `contextMenus` ("Open link in GridMark"). There are no host permissions at install time.
- **Opening a URL:**
  - Only after an explicit user action (popup, workspace dialog or context menu).
  - GridMark requests an optional host permission for that **one origin** (for example `https://example.com/*`) and fetches the file from there.
  - `file://` URLs additionally need "Allow access to file URLs".
  - URLs with credentials, or with schemes other than `https`, `http` and `file`, are rejected.
  - The server must allow the request. GridMark does not bypass CORS or authentication.
- **CSP** (`extension_pages`): `script-src 'self'; object-src 'self'; base-uri 'none'; form-action 'none'`. There are no inline scripts and no remote scripts, styles or fonts.
- **No `eval` or `new Function()` in GridMark's code:** ESLint enforces this, and `scripts/verify-dist.mjs` scans the built bundles. Library code contains three known fallback idioms, each allow-listed by exact pattern:
  - `Function('return this')()`, a global-object fallback (`globalThis` exists, so it never runs);
  - the `setImmediate` polyfill's string-handler branch (GridMark never passes a string);
  - the regenerator runtime's strict-mode fallback.
  The browser tests also assert there are zero CSP violations.
- **Untrusted content:**
  - Markdown is rendered with raw HTML allowed, then sanitized with DOMPurify. The allow-list keeps only a few inline styles (`color` and `background-color`, with validated values).
  - Dangerous link targets (`javascript:`, `vbscript:`, and `data:` except images) are removed by markdown-it's link validation and DOMPurify's URL policy. Links get `rel="noopener noreferrer nofollow"`.
  - Relative or `file:` images are shown as placeholders and are never fetched.
  - Spreadsheet text is always rendered as text, never as HTML.
  - Filenames are sanitized before saving.

## Formats and libraries

| Library | Version | License | Used for |
| --- | --- | --- | --- |
| [ExcelJS](https://github.com/exceljs/exceljs) | 4.4.0 | MIT | Reading and writing `.xlsx`, including styles |
| [SheetJS Community Edition](https://sheetjs.com) | 0.20.3 | Apache-2.0 | Reading legacy `.xls`; fallback reader for `.xlsx` files ExcelJS rejects |
| markdown-it | 15 | MIT | Markdown parsing |
| TipTap / ProseMirror | 3.x | MIT | Visual Markdown editor |
| DOMPurify | 3 | Apache-2.0 / MPL-2.0 | HTML sanitization |
| highlight.js / lowlight | 11 / 3 | BSD-3-Clause / MIT | Code highlighting |
| fflate | 0.8 | MIT | Reading theme colors from `.xlsx` zips |
| React, zustand | 19, 5 | MIT | UI |

**SheetJS source:** SheetJS is not published to the npm registry. It is installed from the official CDN tarball, as pinned in `package.json` and `package-lock.json`:

```
https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz
```

**`npm audit` (production dependencies):**
- It reports advisories in `archiver`, `zip-stream`, `glob`, `rimraf` and `unzipper`. ExcelJS uses these only in its Node.js file-system code. GridMark uses ExcelJS's prebuilt browser bundle (`exceljs.bare.min.js`), which does not contain them.
- The browser bundle does include `uuid`, but calls only `v4()`. The `uuid` advisory concerns `v3`/`v5`/`v6` with a caller-supplied buffer.
- `npm audit fix --force` would downgrade ExcelJS to 1.7.0, so it was not applied.

### Markdown color representation

Text color and highlight are stored as inline HTML, which most Markdown renderers display:

```md
This is <span style="color: #dc2626">red</span> and <span style="background-color: #fff59d">highlighted</span>.
```

The serializer keeps every unedited top-level block byte-for-byte, so opening and saving a file without edits reproduces it exactly. Edited blocks are re-serialized in a normalized style; for example, `*` emphasis becomes `_`.

## Known limitations

- **No formula engine.**
  - Untouched formulas keep their formula text and cached value.
  - Excel recalculates on open, because `fullCalcOnLoad` is set.
  - A formula cell you edit becomes a literal value.
  - Inserting or deleting rows and columns, renaming sheets and deleting sheets rewrite formula references. Nothing is evaluated, so cached results can be stale until Excel recalculates.
  - A formula with no cached value shows its formula text.
- **`.xls` styles:**
  - SheetJS Community Edition reads `.xls` values, sheets, merges, sizes and cached formula results. Of the formatting, it reads only solid fills, not fonts, borders or number formats.
  - GridMark therefore warns that `.xls` formatting may be lost and always saves as a new `.xlsx`.
  - It cannot write `.xls`.
- **`.xlsx` round-trip:**
  - ExcelJS preserves values, formulas, merges, sizes, number formats, fonts, fills, borders, hyperlinks and notes.
  - Charts, images, pivot tables, macros, slicers and similar parts are not preserved. GridMark detects them and warns before you save.
  - After rows or columns are inserted or deleted, auto-filters, data validation and conditional formatting on that sheet are dropped, with a warning.
- **CSV:**
  - Stores values only. Formatting applied during the session is lost when saving `.csv`; GridMark warns and offers `.xlsx` or PDF instead.
  - Reads UTF-8 (with or without a BOM). Files that are not valid UTF-8 are decoded as Windows-1252, with a notice.
  - The delimiter is auto-detected (comma, semicolon, tab or pipe) and can be changed from the status bar.
- **Large files:**
  - Files above 25 MB ask before opening.
  - Workbooks above 250,000 cells open with a warning.
  - The grid is virtualized, but the whole workbook is held in memory.
- **Images in Markdown:** only `https:`, `http:` and `data:` image URLs are displayed. Relative image paths cannot be resolved for a file opened from disk.
- **PDF:** produced by the browser's print engine. Page breaks, headers and footers follow Chrome's print settings.

## Tests

- **Unit tests** (`tests/unit/`, Vitest) cover:
  - CSV parsing and serialization (RFC 4180 quoting, BOM, delimiters, line endings);
  - formula reference shifting;
  - row, column and sheet operations;
  - undo history;
  - `.xlsx` style round-trip, theme colors, cached formulas and `.xls`→`.xlsx` conversion;
  - Markdown parsing, sanitization, serialization and preservation, and HTML export.
- **Browser tests** (`tests/e2e/`, Playwright) load `dist/` into Chromium and drive the popup and the workspace. Every test fails on any CSP violation or console error.
- **Fixtures:**
  - The fixtures in `tests/fixtures/` are generated by `npm run fixtures` (`scripts/make-fixtures.mjs`).
  - The `.xls` fixture is generated separately by `scripts/make-xls-fixture.py` (requires Python with `xlwt`), because SheetJS Community Edition cannot write `.xls` formulas with cached values.

**Not covered by automation:**
- **Native windows:** the real save and print dialogs are native OS windows. The tests replace `showSaveFilePicker` and `print()` with in-page recorders, and test the download fallback separately.
- **Permissions:** permission prompts, real URL fetching, `file://` access with the setting on, and context menus need manual checks.
