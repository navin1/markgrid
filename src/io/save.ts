// Saving: File System Access API when available (with in-place writes to an existing handle),
// falling back to an <a download> download. Callers get an explicit outcome so the UI never
// reports success for a cancelled or failed write.

import { sanitizeFileName } from './url-validate';

export interface FileKind {
  ext: string;
  mime: string;
  description: string;
}

export const KINDS = {
  md: { ext: 'md', mime: 'text/markdown', description: 'Markdown document' },
  csv: { ext: 'csv', mime: 'text/csv', description: 'CSV (comma-separated values)' },
  xlsx: { ext: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', description: 'Excel workbook' },
  html: { ext: 'html', mime: 'text/html', description: 'HTML document' },
} satisfies Record<string, FileKind>;

export type SaveOutcome =
  | { status: 'saved'; name: string; handle: FileSystemFileHandle | null }
  | { status: 'downloaded'; name: string }
  | { status: 'cancelled' };

export function withExtension(name: string, ext: string): string {
  const base = sanitizeFileName(name.replace(/\.[^.]+$/, '')) || 'Untitled';
  return `${base}.${ext}`;
}

async function ensureWritePermission(handle: FileSystemFileHandle): Promise<boolean> {
  if (!handle.queryPermission || !handle.requestPermission) return true;
  const opts = { mode: 'readwrite' as const };
  if ((await handle.queryPermission(opts)) === 'granted') return true;
  return (await handle.requestPermission(opts)) === 'granted';
}

async function writeHandle(handle: FileSystemFileHandle, blob: Blob): Promise<void> {
  const writable = await handle.createWritable();
  try {
    await writable.write(blob);
    await writable.close();
  } catch (e) {
    try {
      await writable.abort();
    } catch {
      /* ignore */
    }
    throw e;
  }
}

/** Trigger a browser download. Returns once the download was handed to the browser. */
export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export interface SaveOptions {
  kind: FileKind;
  suggestedName: string;
  /** Existing handle to overwrite in place (Save). Omit for Save As / Export. */
  handle?: FileSystemFileHandle | null;
}

export async function saveBlob(blob: Blob, opts: SaveOptions): Promise<SaveOutcome> {
  const name = withExtension(opts.suggestedName, opts.kind.ext);
  if (opts.handle) {
    if (!(await ensureWritePermission(opts.handle))) throw new Error('Permission to write to the file was denied.');
    await writeHandle(opts.handle, blob);
    return { status: 'saved', name: opts.handle.name, handle: opts.handle };
  }
  if (typeof window.showSaveFilePicker === 'function') {
    let handle: FileSystemFileHandle;
    try {
      handle = await window.showSaveFilePicker({
        suggestedName: name,
        types: [{ description: opts.kind.description, accept: { [opts.kind.mime]: [`.${opts.kind.ext}`] } }],
      });
    } catch (e) {
      const err = e as DOMException;
      if (err?.name === 'AbortError') return { status: 'cancelled' };
      // SecurityError/NotAllowedError (e.g. no user activation or blocked): use a download.
      if (err?.name === 'SecurityError' || err?.name === 'NotAllowedError' || err?.name === 'TypeError') {
        downloadBlob(blob, name);
        return { status: 'downloaded', name };
      }
      throw e;
    }
    await writeHandle(handle, blob);
    return { status: 'saved', name: handle.name, handle };
  }
  downloadBlob(blob, name);
  return { status: 'downloaded', name };
}
