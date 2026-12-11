// Light/Dark theme persisted locally (localStorage for instant startup, mirrored to
// chrome.storage.local so the popup matches).

export type Theme = 'light' | 'dark';
const KEY = 'gridmark.theme';

export function initialTheme(): Theme {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'light' || v === 'dark') return v;
  } catch {
    /* ignore */
  }
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}

export function persistTheme(theme: Theme): void {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    /* ignore */
  }
  try {
    void chrome.storage?.local?.set({ [KEY]: theme });
  } catch {
    /* ignore */
  }
}

export async function storedTheme(): Promise<Theme | null> {
  try {
    const r = await chrome.storage.local.get(KEY);
    const v = r[KEY];
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}
