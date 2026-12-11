// Color helpers shared by import/export: ARGB ↔ hex, theme/indexed palette resolution, tint.

export const DEFAULT_THEME = [
  'FFFFFF', // 0 lt1
  '000000', // 1 dk1
  'E7E6E6', // 2 lt2
  '44546A', // 3 dk2
  '4472C4', // 4 accent1
  'ED7D31', // 5 accent2
  'A5A5A5', // 6 accent3
  'FFC000', // 7 accent4
  '5B9BD5', // 8 accent5
  '70AD47', // 9 accent6
  '0563C1', // 10 hlink
  '954F72', // 11 folHlink
];

// Legacy BIFF indexed palette (0-63) + system fg/bg (64, 65).
const INDEXED = (
  '000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF ' +
  '800000 008000 000080 808000 800080 008080 C0C0C0 808080 9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF ' +
  '000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 ' +
  '3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333 ' +
  '000000 FFFFFF'
).split(' ');

export interface ExcelColor {
  argb?: string;
  theme?: number;
  tint?: number;
  indexed?: number;
}

export const HEX_RE = /^#[0-9a-f]{6}$/i;

export function normalizeHex(input: string): string | null {
  let s = input.trim();
  if (!s.startsWith('#')) s = `#${s}`;
  if (/^#[0-9a-f]{3}$/i.test(s)) s = `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  return HEX_RE.test(s) ? s.toLowerCase() : null;
}

/** Parse rgb()/rgba()/hex CSS colors to #rrggbb; null when unsupported or transparent. */
export function cssColorToHex(input: string): string | null {
  const s = input.trim().toLowerCase();
  const hex = normalizeHex(s);
  if (hex && s.startsWith('#')) return hex;
  const m = /^rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/.exec(s);
  if (m) {
    if (m[4] !== undefined && parseFloat(m[4]) === 0) return null;
    const to = (v: string) => Math.max(0, Math.min(255, Number(v))).toString(16).padStart(2, '0');
    return `#${to(m[1])}${to(m[2])}${to(m[3])}`;
  }
  return NAMED[s] ?? null;
}

const NAMED: Record<string, string> = {
  black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00',
  orange: '#ffa500', purple: '#800080', gray: '#808080', grey: '#808080', pink: '#ffc0cb', brown: '#a52a2a',
  cyan: '#00ffff', magenta: '#ff00ff', lime: '#00ff00', navy: '#000080', teal: '#008080', maroon: '#800000',
  olive: '#808000', silver: '#c0c0c0', gold: '#ffd700', crimson: '#dc143c', indigo: '#4b0082', violet: '#ee82ee',
};

function hexToHsl(hex: string): [number, number, number] {
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const f = (p: number, q: number, t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  let r: number, g: number, b: number;
  if (s === 0) r = g = b = l;
  else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = f(p, q, h + 1 / 3);
    g = f(p, q, h);
    b = f(p, q, h - 1 / 3);
  }
  const to = (v: number) => Math.round(v * 255).toString(16).padStart(2, '0');
  return `${to(r)}${to(g)}${to(b)}`.toUpperCase();
}

export function applyTint(hex6: string, tint: number): string {
  if (!tint) return hex6;
  const [h, s, l] = hexToHsl(hex6);
  const nl = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint;
  return hslToHex(h, s, Math.max(0, Math.min(1, nl)));
}

/** Resolve an ExcelJS color object to `#rrggbb`, or undefined. */
export function resolveExcelColor(c: ExcelColor | undefined, theme: string[] = DEFAULT_THEME): string | undefined {
  if (!c) return undefined;
  let hex: string | undefined;
  if (typeof c.argb === 'string' && /^[0-9a-f]{6,8}$/i.test(c.argb)) {
    const a = c.argb.length === 8 ? c.argb.slice(2) : c.argb;
    hex = a.toUpperCase();
  } else if (typeof c.theme === 'number') {
    hex = theme[c.theme] ?? DEFAULT_THEME[c.theme];
  } else if (typeof c.indexed === 'number') {
    hex = INDEXED[c.indexed];
  }
  if (!hex) return undefined;
  if (typeof c.tint === 'number') hex = applyTint(hex, c.tint);
  return `#${hex.toLowerCase()}`;
}

export function hexToArgb(hex: string): string {
  return `FF${hex.replace('#', '').toUpperCase()}`;
}

/** Relative luminance (0..1) used to choose readable text on colored fills. */
export function luminance(hex: string): number {
  const v = hex.replace('#', '');
  const ch = [0, 2, 4].map((i) => {
    const x = parseInt(v.slice(i, i + 2), 16) / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/** Parse `xl/theme/theme1.xml` colour scheme into theme-index order. */
export function parseThemeXml(xml: string): string[] | null {
  const scheme = /<a:clrScheme\b[\s\S]*?<\/a:clrScheme>/.exec(xml)?.[0];
  if (!scheme) return null;
  const get = (tag: string): string | null => {
    const m = new RegExp(`<a:${tag}>\\s*<a:(?:srgbClr val="([0-9A-Fa-f]{6})"|sysClr[^>]*lastClr="([0-9A-Fa-f]{6})")`).exec(scheme);
    return m ? (m[1] ?? m[2]).toUpperCase() : null;
  };
  const order = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
  const out = order.map((t, i) => get(t) ?? DEFAULT_THEME[i]);
  return out;
}

export const PRESET_TEXT_COLORS = [
  '#000000', '#434343', '#666666', '#c00000', '#e03e2d', '#e67e23', '#b8860b',
  '#2dc26b', '#169179', '#3598db', '#1f4e79', '#7030a0', '#b96ad9', '#ffffff',
];

export const PRESET_FILL_COLORS = [
  '#fff59d', '#ffe082', '#ffcc80', '#ffab91', '#f8bbd0', '#e1bee7', '#c5cae9',
  '#bbdefb', '#b2ebf2', '#c8e6c9', '#dcedc8', '#f0f4c3', '#e0e0e0', '#ffffff',
];
