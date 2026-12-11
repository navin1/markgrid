// URL validation shared by the popup and the workspace (no DOM/chrome dependencies).

import { SUPPORTED_EXTENSIONS } from '../shared/launch';

export type UrlCheck = { ok: true; url: URL; ext: string | null } | { ok: false; error: string };

export function extensionFromPath(pathname: string): string | null {
  const last = decodeURIComponentSafe(pathname.split('/').pop() ?? '');
  const m = /\.([A-Za-z0-9]+)$/.exec(last);
  return m ? m[1].toLowerCase() : null;
}

function decodeURIComponentSafe(s: string) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export function validateOpenUrl(input: string): UrlCheck {
  const raw = input.trim();
  if (!raw) return { ok: false, error: 'Enter a URL.' };
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, error: 'That is not a valid URL. Include the scheme, e.g. https://…' };
  }
  if (!['https:', 'http:', 'file:'].includes(url.protocol))
    return { ok: false, error: 'Only https://, http:// and file:// URLs can be opened.' };
  if (url.username || url.password) return { ok: false, error: 'URLs with embedded credentials are not supported.' };
  const ext = extensionFromPath(url.pathname);
  if (url.protocol === 'file:' && (!ext || !SUPPORTED_EXTENSIONS.includes(ext)))
    return { ok: false, error: 'Local files must end in .md, .csv, .xls or .xlsx.' };
  return { ok: true, url, ext: ext && SUPPORTED_EXTENSIONS.includes(ext) ? ext : null };
}

/** Narrowest host permission pattern for the URL's origin. */
export function originPattern(url: URL): string {
  if (url.protocol === 'file:') return 'file:///*';
  return `${url.protocol}//${url.hostname}/*`;
}

/** Safe file name derived from a URL (or Content-Disposition), with a supported extension. */
export function fileNameFromUrl(url: URL, contentDisposition?: string | null, contentType?: string | null): string {
  let name = '';
  const cd = contentDisposition ?? '';
  const star = /filename\*\s*=\s*(?:UTF-8'')?([^;]+)/i.exec(cd);
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(cd);
  if (star) name = decodeURIComponentSafe(star[1].trim().replace(/^"|"$/g, ''));
  else if (plain) name = plain[1].trim();
  if (!name) name = decodeURIComponentSafe(url.pathname.split('/').pop() ?? '');
  name = sanitizeFileName(name) || 'download';
  const ext = extensionFromPath(name);
  if (!ext || !SUPPORTED_EXTENSIONS.includes(ext)) {
    const ct = (contentType ?? '').toLowerCase();
    if (ct.includes('markdown')) name += '.md';
    else if (ct.includes('csv')) name += '.csv';
    else if (ct.includes('spreadsheetml')) name += '.xlsx';
    else if (ct.includes('ms-excel')) name += '.xls';
  }
  return name;
}

/** Remove path separators, control characters and characters invalid on common file systems. */
export function sanitizeFileName(name: string): string {
  // eslint-disable-next-line no-control-regex
  return name.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, '_').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 180);
}
