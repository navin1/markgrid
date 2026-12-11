import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { MenuButton } from '../components/Menu';
import { DELIMITER_LABELS } from '../sheet/csv';
import { type PendingAction, PENDING_KEY, actionFromQuery } from '../shared/launch';
import { applyTheme, persistTheme } from '../shared/theme';
import {
  closeDocWithConfirm,
  exportDoc,
  fileAccessAllowed,
  newMarkdown,
  newSpreadsheet,
  openDroppedItems,
  openFiles,
  openUrlFlow,
  pickFiles,
  saveDoc,
} from './actions';
import { DialogHost, openDialog } from './dialogs';
import { MarkdownView } from './MarkdownView';
import { SheetView } from './SheetView';
import { type Doc, isDirty, useStore } from './store';
import { MOD } from '../components/ToolButton';

export function App() {
  const docs = useStore((s) => s.docs);
  const activeId = useStore((s) => s.activeId);
  const theme = useStore((s) => s.theme);
  const busy = useStore((s) => s.busy);
  const fileInput = useRef<HTMLInputElement>(null);
  const active = docs.find((d) => d.id === activeId) ?? null;

  useEffect(() => {
    applyTheme(theme);
    persistTheme(theme);
  }, [theme]);

  // Global shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod || e.altKey) return;
      const k = e.key.toLowerCase();
      const id = useStore.getState().activeId;
      if (k === 's') {
        e.preventDefault();
        if (id) void saveDoc(id, e.shiftKey);
      } else if (k === 'o') {
        e.preventDefault();
        void pickFiles(fileInput.current);
      } else if (k === 'p') {
        e.preventDefault();
        if (id) void exportDoc(id, 'pdf');
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // Warn before leaving with unsaved changes
  useEffect(() => {
    const onBefore = (e: BeforeUnloadEvent) => {
      if (useStore.getState().docs.some(isDirty)) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBefore);
    return () => window.removeEventListener('beforeunload', onBefore);
  }, []);

  // Actions handed over from the popup / context menu
  useEffect(() => {
    const handled = new Set<string>();
    const run = (a: PendingAction | null) => {
      if (!a || handled.has(a.nonce)) return;
      handled.add(a.nonce);
      void runAction(a, fileInput.current);
    };
    const fromQuery = actionFromQuery(location.search);
    if (fromQuery) {
      history.replaceState(null, '', location.pathname);
      run(fromQuery);
    }
    const consume = async () => {
      try {
        const r = await chrome.storage.session.get(PENDING_KEY);
        const a = r[PENDING_KEY] as PendingAction | undefined;
        if (a) {
          await chrome.storage.session.remove(PENDING_KEY);
          run(a);
        }
      } catch {
        /* storage unavailable (e.g. opened outside the extension) */
      }
    };
    void consume();
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'session' && changes[PENDING_KEY]?.newValue) void consume();
    };
    try {
      chrome.storage.onChanged.addListener(onChanged);
    } catch {
      /* ignore */
    }
    return () => {
      try {
        chrome.storage.onChanged.removeListener(onChanged);
      } catch {
        /* ignore */
      }
    };
  }, []);

  return (
    <div className="gm-app">
      <TopBar active={active} fileInput={fileInput} />
      <DocTabs />
      <main className="gm-main" id="main">
        {!docs.length && <Welcome fileInput={fileInput} />}
        {docs.map((d) =>
          d.kind === 'markdown' ? (
            <DocFrame key={d.id} doc={d} active={d.id === activeId}>
              <MarkdownView doc={d} active={d.id === activeId} />
            </DocFrame>
          ) : (
            <DocFrame key={d.id} doc={d} active={d.id === activeId}>
              <SheetView doc={d} active={d.id === activeId} />
            </DocFrame>
          ),
        )}
      </main>
      <StatusBar active={active} />
      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        accept=".md,.markdown,.csv,.xls,.xlsx,text/markdown,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        data-testid="file-input"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          void openFiles(files.map((file) => ({ file })));
        }}
      />
      <DropOverlay />
      {busy && (
        <div className="gm-busy" role="alert" aria-busy="true" data-testid="busy">
          <div className="gm-busy-card">
            <span className="gm-spinner" aria-hidden="true" />
            <span>{busy}</span>
          </div>
        </div>
      )}
      <DialogHost />
    </div>
  );
}

async function runAction(a: PendingAction, input: HTMLInputElement | null) {
  switch (a.type) {
    case 'new-markdown':
      newMarkdown();
      break;
    case 'new-sheet':
      newSpreadsheet();
      break;
    case 'open-file': {
      // Browsers require a click in this page to show a file picker.
      const r = await openDialog({
        title: 'Open a file',
        testId: 'open-file-dialog',
        body: 'Choose a .md, .csv, .xls or .xlsx file — or drag one anywhere into this window.',
        buttons: [
          { label: 'Cancel', value: 'cancel' },
          { label: 'Choose file…', value: 'choose', variant: 'primary' },
        ],
      });
      if (r.button === 'choose') await pickFiles(input);
      break;
    }
    case 'open-url':
      await openUrlFlow(a.url ?? '');
      break;
    default:
      break;
  }
}

function TopBar({ active, fileInput }: { active: Doc | null; fileInput: React.RefObject<HTMLInputElement | null> }) {
  const theme = useStore((s) => s.theme);
  const setTheme = useStore((s) => s.setTheme);
  const exportItems =
    active?.kind === 'markdown'
      ? [
          { label: 'Markdown (.md)', onSelect: () => void exportDoc(active.id, 'md'), testId: 'export-md' },
          { label: 'Standalone HTML (.html)', onSelect: () => void exportDoc(active.id, 'html'), testId: 'export-html' },
          { label: 'PDF (via print dialog)…', onSelect: () => void exportDoc(active.id, 'pdf'), hint: `${MOD}P`, testId: 'export-pdf' },
        ]
      : active?.kind === 'sheet'
        ? [
            { label: 'Excel workbook (.xlsx)', onSelect: () => void exportDoc(active.id, 'xlsx'), testId: 'export-xlsx' },
            { label: 'CSV — active sheet (.csv)…', onSelect: () => void exportDoc(active.id, 'csv'), testId: 'export-csv' },
            { label: 'PDF (via print dialog)…', onSelect: () => void exportDoc(active.id, 'pdf'), hint: `${MOD}P`, testId: 'export-pdf' },
          ]
        : [];
  return (
    <header className="gm-topbar">
      <div className="gm-brand">
        <img src="/icons/icon48.png" alt="" width="22" height="22" />
        <span>GridMark</span>
      </div>
      <nav className="gm-topbar-actions" aria-label="File">
        <MenuButton
          label="New"
          icon="plus"
          testId="new-menu"
          items={[
            { label: 'New Markdown', onSelect: newMarkdown, testId: 'new-markdown' },
            { label: 'New Spreadsheet', onSelect: newSpreadsheet, testId: 'new-sheet' },
          ]}
        />
        <button type="button" className="gm-btn" onClick={() => void pickFiles(fileInput.current)} title={`Open file (${MOD}O)`} data-testid="open-file">
          <Icon name="open" /> <span>Open</span>
        </button>
        <button type="button" className="gm-btn" onClick={() => void openUrlFlow()} data-testid="open-url">
          <Icon name="globe" /> <span>Open URL</span>
        </button>
        <span className="gm-sep" role="separator" aria-orientation="vertical" />
        <button type="button" className="gm-btn" disabled={!active} onClick={() => active && void saveDoc(active.id)} title={`Save (${MOD}S)`} data-testid="save">
          <Icon name="save" /> <span>Save</span>
        </button>
        <button type="button" className="gm-btn" disabled={!active} onClick={() => active && void saveDoc(active.id, true)} title={`Save As (${MOD}Shift+S)`} data-testid="save-as">
          <span>Save As…</span>
        </button>
        {active ? <MenuButton label="Export" icon="export" items={exportItems} testId="export-menu" /> : null}
      </nav>
      <div className="gm-topbar-right">
        <button type="button" className="gm-tool" aria-label="Help with local files" title="Help with local files" onClick={() => void showFileAccessHelp()}>
          <Icon name="help" />
        </button>
        <button
          type="button"
          className="gm-tool"
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          aria-pressed={theme === 'dark'}
          data-testid="theme-toggle"
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        >
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
        </button>
      </div>
    </header>
  );
}

async function showFileAccessHelp() {
  const allowed = await fileAccessAllowed();
  await openDialog({
    title: 'Opening local files',
    testId: 'help-dialog',
    body: (
      <div>
        <p>
          <strong>Easiest:</strong> use <em>Open</em> or drag files into this window. This always works and lets GridMark save back to the same file.
        </p>
        <p>
          To open <code>file://</code> links (for example from the right-click menu “Open link in GridMark”), Chrome requires a setting:
        </p>
        <ol>
          <li>Go to chrome://extensions (edge://extensions in Edge).</li>
          <li>Click “Details” on GridMark.</li>
          <li>Turn on “Allow access to file URLs”.</li>
        </ol>
        <p data-testid="file-access-state">
          Current status: <strong>{allowed ? 'allowed' : 'not allowed'}</strong>.
        </p>
      </div>
    ),
    buttons: [{ label: 'Close', value: 'ok', variant: 'primary' }],
  });
}

function DocTabs() {
  const docs = useStore((s) => s.docs);
  const activeId = useStore((s) => s.activeId);
  const setActive = useStore((s) => s.setActive);
  if (!docs.length) return null;
  return (
    <div className="gm-doctabs" role="tablist" aria-label="Open documents" data-testid="doc-tabs">
      {docs.map((d, i) => {
        const dirty = isDirty(d);
        const selected = d.id === activeId;
        return (
          <div key={d.id} className={`gm-doctab${selected ? ' is-active' : ''}`}>
            <button
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              data-testid={`doc-tab-${i}`}
              title={d.name}
              onClick={() => setActive(d.id)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                  e.preventDefault();
                  const n = (i + (e.key === 'ArrowRight' ? 1 : -1) + docs.length) % docs.length;
                  setActive(docs[n].id);
                  requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-testid="doc-tab-${n}"]`)?.focus());
                }
              }}
            >
              <Icon name={d.kind === 'markdown' ? 'markdown' : 'sheet'} />
              <span className="gm-doctab-name">{d.name}</span>
              {dirty && (
                <span className="gm-dirty" aria-label="unsaved changes" title="Unsaved changes" data-testid="dirty-indicator">
                  ●
                </span>
              )}
            </button>
            <button type="button" className="gm-doctab-close" aria-label={`Close ${d.name}`} title={`Close ${d.name}`} onClick={() => void closeDocWithConfirm(d.id)} data-testid={`close-tab-${i}`}>
              <Icon name="close" size={12} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

function DocFrame({ doc, active, children }: { doc: Doc; active: boolean; children: React.ReactNode }) {
  const dismiss = useStore((s) => s.dismissWarning);
  return (
    <div className="gm-docframe" hidden={!active}>
      {doc.warnings.length > 0 && (
        <div className="gm-warnings" data-testid="doc-warnings">
          {doc.warnings.map((w, i) => (
            <div key={`${i}-${w.slice(0, 20)}`} className="gm-warning" role="note">
              <Icon name="warning" />
              <p>{w}</p>
              <button type="button" className="gm-tool" aria-label="Dismiss notice" onClick={() => dismiss(doc.id, i)}>
                <Icon name="close" size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
      {children}
    </div>
  );
}

function Welcome({ fileInput }: { fileInput: React.RefObject<HTMLInputElement | null> }) {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  useEffect(() => {
    void fileAccessAllowed().then(setAllowed);
  }, []);
  return (
    <section className="gm-welcome" aria-labelledby="welcome-title" data-testid="welcome">
      <h1 id="welcome-title">GridMark</h1>
      <p className="gm-lead">View, edit, color, and export Markdown, CSV, XLS and XLSX files — entirely on your device.</p>
      <div className="gm-welcome-actions">
        <button type="button" className="gm-card-btn" onClick={newMarkdown} data-testid="welcome-new-md">
          <Icon name="markdown" size={28} />
          <strong>New Markdown</strong>
          <span>Blank document with a visual editor</span>
        </button>
        <button type="button" className="gm-card-btn" onClick={newSpreadsheet} data-testid="welcome-new-sheet">
          <Icon name="sheet" size={28} />
          <strong>New Spreadsheet</strong>
          <span>Blank workbook, saves as .xlsx</span>
        </button>
        <button type="button" className="gm-card-btn" onClick={() => void pickFiles(fileInput.current)} data-testid="welcome-open">
          <Icon name="open" size={28} />
          <strong>Open File…</strong>
          <span>.md, .csv, .xls, .xlsx</span>
        </button>
        <button type="button" className="gm-card-btn" onClick={() => void openUrlFlow()} data-testid="welcome-open-url">
          <Icon name="globe" size={28} />
          <strong>Open URL…</strong>
          <span>Download from a link you trust</span>
        </button>
      </div>
      <div className="gm-dropzone" aria-hidden="true">
        Drop files anywhere in this window to open them
      </div>
      <aside className="gm-guide" aria-labelledby="guide-title" data-testid="file-access-guide">
        <h2 id="guide-title">
          <Icon name="info" /> Local file links
        </h2>
        <p>
          Opening and dropping files always works. To open <code>file://</code> links directly, enable <strong>“Allow access to file URLs”</strong> for GridMark in <code>chrome://extensions</code> → Details.{' '}
          {allowed !== null && (
            <span className="gm-badge" data-testid="file-access-status">
              {allowed ? 'Enabled' : 'Not enabled'}
            </span>
          )}
        </p>
      </aside>
    </section>
  );
}

function StatusBar({ active }: { active: Doc | null }) {
  const status = useStore((s) => s.status);
  const updateDoc = useStore((s) => s.updateDoc);
  const [visible, setVisible] = useState(status);
  useEffect(() => {
    setVisible(status);
    if (!status || status.kind === 'error') return;
    const t = window.setTimeout(() => setVisible(null), 8000);
    return () => window.clearTimeout(t);
  }, [status]);
  const dirty = active ? isDirty(active) : false;

  const csvSettings = async () => {
    if (active?.kind !== 'sheet') return;
    const r = await openDialog({
      title: 'CSV format',
      body: 'Used when saving this CSV file. Detected from the file when it was opened.',
      fields: [
        { type: 'select', name: 'delimiter', label: 'Delimiter', options: Object.entries(DELIMITER_LABELS).map(([value, label]) => ({ value, label })) },
        { type: 'checkbox', name: 'bom', label: 'Write UTF-8 BOM (for Excel)' },
        { type: 'select', name: 'lineEnding', label: 'Line endings', options: [{ value: '\r\n', label: 'CRLF (Windows / RFC 4180)' }, { value: '\n', label: 'LF (Unix)' }] },
      ],
      values: { delimiter: active.csv.delimiter, bom: active.csv.bom, lineEnding: active.csv.lineEnding },
      buttons: [
        { label: 'Cancel', value: 'cancel' },
        { label: 'Apply', value: 'ok', variant: 'primary' },
      ],
    });
    if (r.button === 'ok')
      updateDoc(active.id, { csv: { delimiter: r.values.delimiter as never, bom: !!r.values.bom, lineEnding: r.values.lineEnding as '\n' | '\r\n' } });
  };

  return (
    <footer className="gm-statusbar">
      <div className={`gm-status gm-status-${visible?.kind ?? 'info'}`} role="status" aria-live="polite" data-testid="status">
        {visible && (
          <>
            <Icon name={visible.kind === 'error' ? 'warning' : visible.kind === 'success' ? 'check' : 'info'} />
            <span>{visible.text}</span>
          </>
        )}
      </div>
      {active && (
        <div className="gm-status-right">
          {active.kind === 'sheet' && active.format === 'csv' && (
            <button type="button" className="gm-linkbtn" onClick={() => void csvSettings()} data-testid="csv-settings">
              CSV · {DELIMITER_LABELS[active.csv.delimiter]} · UTF-8{active.csv.bom ? ' with BOM' : ''} · {active.csv.lineEnding === '\r\n' ? 'CRLF' : 'LF'}
            </button>
          )}
          {active.kind === 'sheet' && active.format === 'xls' && <span className="gm-badge">.xls — saves as .xlsx</span>}
          {active.kind === 'markdown' && <span>Markdown · UTF-8{active.bom ? ' with BOM' : ''}</span>}
          <span className={`gm-savestate${dirty ? ' is-dirty' : ''}`} data-testid="save-state">
            {dirty ? '● Unsaved changes' : '✓ Saved'}
          </span>
        </div>
      )}
    </footer>
  );
}

function DropOverlay() {
  const [over, setOver] = useState(false);
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      setOver(true);
    };
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setOver(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e) || !e.dataTransfer) return;
      e.preventDefault();
      depth = 0;
      setOver(false);
      void openDroppedItems(e.dataTransfer);
    };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);
  if (!over) return null;
  return (
    <div className="gm-drop" aria-hidden="true">
      <div className="gm-drop-card">
        <Icon name="open" size={32} />
        <p>Drop to open .md, .csv, .xls or .xlsx</p>
      </div>
    </div>
  );
}
