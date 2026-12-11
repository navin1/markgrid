# GridMark

GridMark is a Chrome and Microsoft Edge extension for viewing, editing, styling and exporting **Markdown** (`.md`), **CSV** (`.csv`) and **Excel** (`.xls`, `.xlsx`) files.

- **Local-first:** your files never leave your computer. There is no server, account or analytics.
- **Safe by design:** minimal permissions, a strict Content Security Policy, and no remote or dynamically evaluated code.

---

## Contents

1. [Features](#features)
2. [Quick start (already built)](#quick-start-already-built)
3. [Setup on macOS](#setup-on-macos)
4. [Setup on Windows](#setup-on-windows)
5. [Using GridMark](#using-gridmark)
6. [Keyboard shortcuts](#keyboard-shortcuts)
7. [Updating after code changes](#updating-after-code-changes)
8. [Running the tests](#running-the-tests)
9. [Troubleshooting](#troubleshooting)
10. [Project structure](#project-structure)
11. [Permissions and security](#permissions-and-security)
12. [Formats and libraries](#formats-and-libraries)
13. [Known limitations](#known-limitations)

---

## Features

### General
- **Popup** (toolbar icon): Open Workspace, New Markdown, New Spreadsheet, Open File…, and Open from URL. If a GridMark tab is already open, the action goes to that tab instead of opening another.
- **Workspace tab:**
  - **Documents:** several open at once, each in its own tab with an unsaved-changes dot.
  - **Status bar:** file format, encoding and save state.
- **Opening files:**
  - **Open File** button, or `Ctrl+O` / `⌘O`.
  - Drag and drop one or more files anywhere into the workspace.
  - **Open URL:** GridMark asks permission for that one website only, then downloads the file.
  - **Right-click menu:** "Open link in GridMark" on a link, and "Open this file in GridMark" on a page.
- **Feedback:**
  - A loading indicator while files are read.
  - Clear error messages for empty, corrupt or unsupported files.
  - Warnings for files over 25 MB or spreadsheets with more than 250,000 cells.
- **Unsaved changes:**
  - Tracked per document, and per sheet in workbooks.
  - Closing a document with unsaved changes offers **Save**, **Discard changes** or **Cancel**.
  - Closing or reloading the tab with unsaved changes asks for confirmation.
- **Light and dark theme**, remembered between sessions. Exports are light unless you choose otherwise.
- **File-access guide:** the welcome screen and the **?** button explain how to enable `file://` links. They never block the file picker or drag-and-drop.

### Markdown editor
- **Two modes:**
  - **Visual:** what-you-see-is-what-you-get editing.
  - **Raw Markdown:** edit the source text directly.
  - Switching modes keeps your content.
- **Toolbar:**
  - Paragraph and Heading 1–6.
  - Bold, Italic, Underline, Strikethrough, Inline code and Link.
  - Bulleted, numbered and task (checkbox) lists, including nested ones.
  - Blockquote, Code block (with syntax highlighting) and Horizontal rule.
  - Tables: insert, add a row or column, delete a row, column or table.
  - Clear formatting, Undo and Redo.
- **Text color and highlight:** pick a preset, enter a custom hex color (for example `#1d4ed8`), or reset. Colors are saved as standard inline HTML: `<span style="color: …">`.
- **Supported syntax:** headings, emphasis, links, images, lists, task lists, tables, code (inline and fenced), blockquotes, horizontal rules, reference links, and YAML front matter (kept as-is).
- **Clean saving:** parts of the document you didn't edit are written back exactly as they were.
- **Safe rendering:** embedded HTML is sanitized; scripts, event handlers and dangerous links are removed.
- **Export:**
  - `.md`.
  - Standalone `.html` (sanitized, self-contained and styled).
  - PDF (through the print dialog).

### Spreadsheet editor
- **Grid:** fast virtualized grid with sticky row and column headers, merged cells, and multiple sheets.
- **Selection:**
  - Click a cell, or drag across a range.
  - Shift+Click extends the selection.
  - Click a row or column header to select the whole row or column.
  - Click the corner, or press `Ctrl+A` / `⌘A`, to select everything.
- **Editing:**
  - Type to replace a cell's contents.
  - Press `Enter`, `F2` or double-click to edit the existing text.
  - `Enter` commits and moves down; `Tab` commits and moves right; `Escape` cancels.
  - `Delete` or `Backspace` clears the selected cells.
- **Clipboard:** copy, cut and paste ranges. Copied data uses tab-separated text, so pasting into Excel or Google Sheets works.
- **Structure:**
  - Insert rows above or below, and columns left or right.
  - Delete the selected rows or columns.
  - Resize columns or rows by dragging a header edge, or set exact pixel sizes with **Row height and column width…** (keyboard-accessible).
- **Formatting** (for a cell, range, whole row or whole column):
  - Bold, Italic, Underline.
  - Align left, center or right.
  - Wrap text.
  - **Text color** and **Fill color**: presets, custom hex, or reset.
  - Clear formatting.
- **Find and filter:**
  - `Ctrl+F` / `⌘F` opens the find bar.
  - Matches are highlighted; use Next and Previous to move between them.
  - **Show only matching rows** filters the view.
- **Undo and redo** for every edit, formatting change and structural change.
- **Sheets:**
  - Add a sheet with **+**.
  - Switch sheets with the tabs at the bottom.
  - The **⋯** menu offers Rename, Duplicate and Delete; deleting a sheet that has data asks first.
- **Formulas:** shown with their last calculated values. Cell references update when you insert or delete rows or columns, or rename or delete sheets. There is no calculation engine (see [Known limitations](#known-limitations)).
- **CSV specifics:**
  - Supports quoted fields, embedded commas and quotes, and multi-line cells (RFC 4180).
  - Supports an optional UTF-8 BOM.
  - Delimiter is auto-detected: comma, semicolon, tab or pipe.
  - The status bar shows the delimiter, BOM and line endings; click it to change them.
  - You can format a CSV during the session. When saving, GridMark warns that CSV stores values only and offers to export `.xlsx` or PDF instead.
- **`.xls` (legacy Excel):** opens with a notice and is saved as a new `.xlsx`.

### Save and export
- **Save** (`Ctrl+S` / `⌘S`): writes back to the original file when the browser allows it; otherwise asks where to save.
- **Save As** (`Ctrl+Shift+S` / `⌘⇧S`): always asks for a location.
- **Download fallback:** if the browser lacks the save-file dialog API, the file is downloaded instead.
- **Honest status:** a cancelled or failed save is never reported as saved, and the document stays marked as unsaved.

| Opened as | Save | Export menu |
| --- | --- | --- |
| `.md` | `.md` | `.md`, standalone `.html`, `.pdf` |
| `.csv` | `.csv` (values only; warns first if formatting would be lost) | `.csv`, `.xlsx`, `.pdf` |
| `.xlsx` | `.xlsx` | `.xlsx`, `.csv` (active sheet only), `.pdf` |
| `.xls` | new `.xlsx` (with a notice) | `.xlsx`, `.csv` (active sheet only), `.pdf` |

**PDF export** prepares a print layout and opens the browser's print dialog. Set **Destination** to **Save as PDF** and click **Save**. Options:
- Markdown: portrait or landscape; optionally keep a dark background.
- Spreadsheets: active sheet or all sheets, portrait or landscape, fit to page width, gridlines, and row and column headings.

---

## Quick start (already built)

If the `dist/` folder already exists, for example because someone has built the project for you:

1. Open Chrome and go to `chrome://extensions`.
2. Turn on **Developer mode** (top-right).
3. Click **Load unpacked** and select the `dist` folder.
4. Pin GridMark: click the puzzle-piece icon in the toolbar, then the pin next to **GridMark**.

Otherwise, follow the full setup for your system below.

---

## Setup on macOS

### Step 1: install the tools (one time)

1. **Git.** Open **Terminal** (Applications → Utilities → Terminal) and run:
   ```sh
   git --version
   ```
   If macOS offers to install the **Command Line Developer Tools**, click **Install** and wait for it to finish.
2. **Node.js 20 or newer.** Choose one:
   - **Installer:** download the **LTS** `.pkg` from <https://nodejs.org> and run it.
   - **Homebrew** (if you use it):
     ```sh
     brew install node
     ```
3. Check that Node and npm work:
   ```sh
   node -v    # should print v20.x or newer
   npm -v
   ```

### Step 2: get the code

Clone the repository:
```sh
cd ~
git clone <your-repository-url> markgrid
cd markgrid
```
If you already have the folder (for example `/Users/<you>/markgrid`), just `cd` into it.

### Step 3: install dependencies and build

```sh
npm install
npm run build
```
- `npm install` downloads the libraries. It needs internet access the first time, including `cdn.sheetjs.com` for SheetJS.
- `npm run build` creates the `dist/` folder and verifies it. The run should end with `dist verification passed`.

### Step 4: load the extension in Chrome

1. Open Google Chrome.
2. In the address bar, type `chrome://extensions` and press Return.
3. Turn on **Developer mode** with the switch in the top-right corner.
4. Click **Load unpacked**.
5. In the folder dialog, select the **`dist`** folder inside the project (for example `/Users/<you>/markgrid/dist`) and click **Select**.
   - **Tip:** press `⌘⇧G`, paste the full path, and press Return.
6. **GridMark** now appears in the list of extensions with its blue grid icon.
7. Click the **puzzle-piece** icon in the toolbar, then the **pin** next to GridMark, so the icon stays visible.
8. Click the GridMark icon and choose **Open Workspace** to start.

### Step 5 (optional): allow local file links

You only need this to open `file://` links (for example from the right-click menu). The file picker and drag-and-drop work without it.

1. Go to `chrome://extensions`.
2. Click **Details** on GridMark.
3. Turn on **Allow access to file URLs**.

### Microsoft Edge on macOS

The same steps work. Use `edge://extensions`, turn on **Developer mode** in the left sidebar, click **Load unpacked**, and select the `dist` folder.

---

## Setup on Windows

These steps use **PowerShell** (Start menu → type "PowerShell" → **Windows PowerShell**). Command Prompt also works for every command.

### Step 1: install the tools (one time)

1. **Git:** download and run the installer from <https://git-scm.com/download/win>. The default options are fine.
2. **Node.js 20 or newer:** download the **LTS** Windows Installer (`.msi`) from <https://nodejs.org> and run it with the default options.
3. Alternatively, if you use **winget**:
   ```powershell
   winget install Git.Git
   winget install OpenJS.NodeJS.LTS
   ```
4. **Close and reopen PowerShell** so it picks up the new programs, then check them:
   ```powershell
   git --version
   node -v      # should print v20.x or newer
   npm -v
   ```
   If you see `npm.ps1 cannot be loaded because running scripts is disabled`, see [Troubleshooting](#troubleshooting).

### Step 2: get the code

Clone the repository:
```powershell
cd $HOME
git clone <your-repository-url> markgrid
cd markgrid
```
The project is now in `C:\Users\<you>\markgrid`.

### Step 3: install dependencies and build

```powershell
npm install
npm run build
```
The build should end with `dist verification passed`, and you'll have a `C:\Users\<you>\markgrid\dist` folder.

### Step 4: load the extension in Chrome

1. Open Google Chrome.
2. In the address bar, type `chrome://extensions` and press Enter.
3. Turn on **Developer mode** with the switch in the top-right corner.
4. Click **Load unpacked**.
5. Browse to `C:\Users\<you>\markgrid\dist`, select the **`dist`** folder, and click **Select Folder**.
   - **Tip:** paste the full path into the dialog's address bar.
6. **GridMark** now appears in the list of extensions.
7. Click the **puzzle-piece** icon in the toolbar, then the **pin** next to GridMark.
8. Click the GridMark icon and choose **Open Workspace**.

### Step 5 (optional): allow local file links

1. Go to `chrome://extensions`.
2. Click **Details** on GridMark.
3. Turn on **Allow access to file URLs**.

### Microsoft Edge on Windows

1. Open Edge and go to `edge://extensions`.
2. Turn on **Developer mode** in the left sidebar.
3. Click **Load unpacked** and select the `dist` folder.
4. Click the **Extensions** (puzzle-piece) icon, then the **eye** icon next to GridMark to show it in the toolbar.

> **Note:** Chrome may show a "Disable developer mode extensions" banner on startup. This is normal for unpacked extensions; click the × to dismiss it. Don't click **Disable**.

---

## Using GridMark

1. **Start:** click the GridMark toolbar icon.
   - **Open Workspace** opens the main GridMark tab.
   - **New Markdown** or **New Spreadsheet** opens a blank document.
   - **Open File…** shows a "Choose file…" button in the workspace. Browsers only allow a file picker after you click inside the page.
   - **Open from URL:** paste an `https://` link to a `.md`, `.csv`, `.xls` or `.xlsx` file and click **Open**. Then confirm in the workspace; Chrome asks to allow access to that one site.
2. **Open more files:** drag them into the window, or use **Open** in the top bar.
3. **Edit:** use the toolbar above the document. In spreadsheets, click a cell and start typing.
4. **Save:** press `Ctrl+S` / `⌘S` or click **Save**. To change the format, use **Export**.
5. **PDF:** choose **Export → PDF**, pick your options, and click **Open print dialog**. In the print dialog, set **Destination** to **Save as PDF**.
6. **Theme:** the moon or sun button in the top-right switches between light and dark.
7. **Help:** the **?** button explains local file access and shows whether file URL access is turned on.

---

## Keyboard shortcuts

| Action | Windows | macOS |
| --- | --- | --- |
| Save | `Ctrl+S` | `⌘S` |
| Save As | `Ctrl+Shift+S` | `⌘⇧S` |
| Open file | `Ctrl+O` | `⌘O` |
| Export PDF | `Ctrl+P` | `⌘P` |
| Undo | `Ctrl+Z` | `⌘Z` |
| Redo | `Ctrl+Shift+Z` or `Ctrl+Y` | `⌘⇧Z` |
| Bold / Italic / Underline | `Ctrl+B` / `Ctrl+I` / `Ctrl+U` | `⌘B` / `⌘I` / `⌘U` |
| Find in sheet | `Ctrl+F` | `⌘F` |
| Select all cells | `Ctrl+A` | `⌘A` |
| Edit cell | `F2` or `Enter` | `F2` or `Return` |
| Commit and move down / right | `Enter` / `Tab` | `Return` / `Tab` |
| Cancel cell edit | `Esc` | `Esc` |
| Move selection | Arrow keys, `PageUp`/`PageDown`, `Home`/`End` | Arrow keys, `fn`+arrows |
| Extend selection | `Shift`+arrows | `⇧`+arrows |
| Clear cells | `Delete` / `Backspace` | `Delete` |
| Switch document or sheet tab | focus a tab, then `←` / `→` | focus a tab, then `←` / `→` |

---

## Updating after code changes

1. Pull or edit the code, then rebuild:
   ```sh
   git pull          # if you work from a remote repository
   npm install       # only if package.json changed
   npm run build
   ```
2. On `chrome://extensions`, click the **reload** icon (↻) on the GridMark card.
3. Reload any open GridMark tabs.

During development, `npm run dev` rebuilds `dist/` automatically whenever a file changes. You still need to click ↻ in `chrome://extensions` to load the new build.

---

## Running the tests

Run these from the project folder. They work the same on macOS (Terminal) and Windows (PowerShell).

| Command | What it does |
| --- | --- |
| `npm run typecheck` | TypeScript type-check |
| `npm run lint` | ESLint (bans `eval` and `new Function`) |
| `npm test` | Unit tests (Vitest) |
| `npm run build` | Production build into `dist/`, plus verification |
| `npm run verify` | Re-runs only the `dist/` verification |
| `npm run test:e2e` | Browser tests (Playwright) against the built `dist/` |
| `npm run check` | All of the above, in order |
| `npm run fixtures` | Regenerates the test files in `tests/fixtures/` |
| `npm run icons` | Regenerates `public/icons/icon{16,48,128}.png` |

Before your first browser-test run, download Playwright's Chromium (about 150 MB):

```sh
npx playwright install chromium
```

The browser tests run headless (without a visible window). Every test fails on any Content Security Policy violation or console error.

---

## Troubleshooting

| Problem | Fix |
| --- | --- |
| **"Manifest file is missing or unreadable"** when loading | You selected the project folder. Select the **`dist`** folder inside it. |
| No `dist` folder | Run `npm install` and then `npm run build`. |
| **Windows:** `npm.ps1 cannot be loaded because running scripts is disabled` | Run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` in PowerShell and answer **Y**, or use **Command Prompt** (`cmd`) instead. |
| `npm install` fails to download `xlsx-0.20.3.tgz` | The network or proxy is blocking `cdn.sheetjs.com`. Allow that host, or retry on another network. |
| `node` or `npm` not found | Reopen the terminal after installing Node.js. On Windows, sign out and back in if it still isn't found. |
| Changes don't show up | Run `npm run build`, click ↻ on the extension card, and reload the GridMark tab. |
| A `file://` link won't open | Turn on **Allow access to file URLs** in the extension's **Details** page, or use **Open File** or drag-and-drop instead. |
| A URL won't open | The website must allow downloads from other sites (CORS) and must not require a login. Download the file and open it locally instead. |
| PDF is not created | In the print dialog, set **Destination** to **Save as PDF**. |
| Extension disappeared after a Chrome update or restart | Unpacked extensions stay installed, but Chrome may disable them. Re-enable GridMark on `chrome://extensions`, or click **Load unpacked** again. |

---

## Project structure

```
markgrid/
├─ public/              manifest.json and icons (copied into dist/)
├─ popup.html           toolbar popup page
├─ workspace.html       main workspace page
├─ src/
│  ├─ background/       service worker (context menus)
│  ├─ popup/            popup logic
│  ├─ workspace/        workspace UI: App, Grid, SheetView, MarkdownView, actions, print, dialogs
│  ├─ components/       shared UI: menus, color picker, icons
│  ├─ markdown/         parse, sanitize, serialize, editor extensions, HTML export
│  ├─ sheet/            workbook model, CSV, xlsx/xls I/O, formulas, history, Web Worker
│  ├─ io/               save/download, URL and filename validation
│  └─ shared/           popup↔workspace handover, theme
├─ scripts/             build verifier, icon and fixture generators
├─ tests/unit/          Vitest unit tests
├─ tests/e2e/           Playwright browser tests
├─ tests/fixtures/      generated sample files
└─ dist/                build output (load this folder; not committed to git)
```

---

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

## Test coverage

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
