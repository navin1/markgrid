// Main-thread client for the spreadsheet worker, with an in-thread fallback if module
// workers are unavailable.

import type { SheetParseResult } from './io';
import type { Workbook } from './model';
import type { WriteResult } from './xlsx';

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };

let worker: Worker | null = null;
let workerBroken = false;
let seq = 0;
const pending = new Map<number, Pending>();

function getWorker(): Worker | null {
  if (workerBroken) return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'gridmark-sheets' });
    worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      if (e.data.ok) p.resolve(e.data.result);
      else p.reject(new Error(e.data.error ?? 'Unknown error'));
    };
    worker.onerror = (ev) => {
      ev.preventDefault?.();
      workerBroken = true;
      for (const [, p] of pending) p.reject(new Error('worker-crashed'));
      pending.clear();
      worker?.terminate();
      worker = null;
    };
    return worker;
  } catch {
    workerBroken = true;
    return null;
  }
}

function call<T>(msg: Record<string, unknown>, transfer: Transferable[] = []): Promise<T> {
  const w = getWorker();
  if (!w) return Promise.reject(new Error('worker-unavailable'));
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    w.postMessage({ ...msg, id }, transfer);
  });
}

async function local() {
  return import('./io');
}

export async function parseSpreadsheetAsync(name: string, buffer: ArrayBuffer): Promise<SheetParseResult> {
  try {
    // Copy so the original stays usable for the in-thread fallback.
    const copy = buffer.slice(0);
    return await call<SheetParseResult>({ op: 'parse', name, buffer: copy }, [copy]);
  } catch (e) {
    const msg = (e as Error).message;
    if (msg !== 'worker-unavailable' && msg !== 'worker-crashed') throw e;
    return (await local()).parseSpreadsheet(name, buffer);
  }
}

export async function writeXlsxAsync(wb: Workbook): Promise<WriteResult> {
  try {
    return await call<WriteResult>({ op: 'write-xlsx', wb });
  } catch (e) {
    const msg = (e as Error).message;
    if (msg !== 'worker-unavailable' && msg !== 'worker-crashed') throw e;
    return (await local()).writeXlsx(wb);
  }
}
