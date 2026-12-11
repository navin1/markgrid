/// <reference lib="webworker" />
// Spreadsheet parsing and .xlsx writing off the main thread so the UI stays responsive.

import { parseSpreadsheet, writeXlsx } from './io';
import type { Workbook } from './model';

export type WorkerRequest =
  | { id: number; op: 'parse'; name: string; buffer: ArrayBuffer }
  | { id: number; op: 'write-xlsx'; wb: Workbook };

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const req = e.data;
  try {
    if (req.op === 'parse') {
      const result = await parseSpreadsheet(req.name, req.buffer);
      (self as unknown as Worker).postMessage({ id: req.id, ok: true, result });
    } else {
      const result = await writeXlsx(req.wb);
      (self as unknown as Worker).postMessage({ id: req.id, ok: true, result }, [result.buffer]);
    }
  } catch (err) {
    const e2 = err as Error;
    (self as unknown as Worker).postMessage({ id: req.id, ok: false, error: e2?.message ?? String(err), userFacing: e2?.name === 'UserFacingError' || e2?.constructor?.name === 'UserFacingError' });
  }
};
