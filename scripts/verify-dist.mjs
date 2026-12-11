// Verifies that dist/ is a self-contained, loadable Manifest V3 extension:
// - manifest.json parses, is MV3, and every referenced file exists (icons, popup, worker)
// - icons are real PNGs with the declared dimensions
// - every script/stylesheet/image referenced by the HTML entry points exists locally
// - no remote script/style URLs, no inline scripts (blocked by extension CSP)
// - no eval()/new Function() in bundles, except known unreachable library fallbacks
// Exits non-zero on any failure.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, process.argv[2] ?? 'dist');
const errors = [];
const notes = [];
const fail = (m) => errors.push(m);

function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

if (!existsSync(dist)) {
  console.error(`dist directory not found: ${dist}`);
  process.exit(1);
}

// ---- manifest
let manifest;
try {
  manifest = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'));
} catch (e) {
  fail(`manifest.json missing or invalid JSON: ${e.message}`);
}
const referenced = new Set();
if (manifest) {
  if (manifest.manifest_version !== 3) fail(`manifest_version must be 3 (got ${manifest.manifest_version})`);
  if (manifest.name !== 'GridMark') fail(`manifest name should be "GridMark" (got ${manifest.name})`);
  for (const k of ['version', 'description']) if (!manifest[k]) fail(`manifest.${k} is missing`);
  const icons = { ...manifest.icons };
  for (const [size, file] of Object.entries(icons)) referenced.add(file) && checkPng(file, Number(size));
  for (const [size, file] of Object.entries(manifest.action?.default_icon ?? {})) referenced.add(file) && checkPng(file, Number(size));
  for (const s of ['16', '48', '128']) if (!icons[s]) fail(`manifest.icons is missing the ${s}px icon`);
  if (manifest.action?.default_popup) referenced.add(manifest.action.default_popup);
  if (manifest.background?.service_worker) referenced.add(manifest.background.service_worker);
  if (manifest.background?.scripts) fail('MV3 must use background.service_worker, not background.scripts');
  const perms = manifest.permissions ?? [];
  const broad = [...(manifest.host_permissions ?? []), ...perms].filter((p) => /<all_urls>|^\*:\/\/\*\/\*$|^https?:\/\/\*\/\*$/.test(p));
  if (broad.length) fail(`broad host permissions requested at install time: ${broad.join(', ')}`);
  const csp = manifest.content_security_policy?.extension_pages ?? '';
  if (/unsafe-eval|unsafe-inline|https?:/.test(csp)) fail(`extension_pages CSP is weakened: ${csp}`);
  notes.push(`permissions: ${perms.join(', ') || '(none)'}; optional hosts: ${(manifest.optional_host_permissions ?? []).join(', ')}`);
}
for (const f of referenced) if (!existsSync(join(dist, f))) fail(`manifest references missing file: ${f}`);

function checkPng(file, size) {
  const p = join(dist, file);
  if (!existsSync(p)) return true; // reported as missing above
  const b = readFileSync(p);
  const sig = '89504e470d0a1a0a';
  if (b.subarray(0, 8).toString('hex') !== sig) fail(`${file} is not a PNG`);
  else {
    const w = b.readUInt32BE(16);
    const h = b.readUInt32BE(20);
    if (w !== size || h !== size) fail(`${file} is ${w}x${h}, expected ${size}x${size}`);
  }
  return true;
}

// ---- HTML entry points
const htmlFiles = walk(dist).filter((f) => f.endsWith('.html'));
for (const need of ['workspace.html', 'popup.html']) if (!existsSync(join(dist, need))) fail(`missing entry point ${need}`);
for (const file of htmlFiles) {
  const html = readFileSync(file, 'utf8');
  const rel = relative(dist, file);
  if (/<script(?![^>]*\bsrc=)[^>]*>\s*\S/i.test(html)) fail(`${rel}: inline <script> content is blocked by the extension CSP`);
  if (/\son[a-z]+\s*=\s*["']/i.test(html)) fail(`${rel}: inline event handler attribute found`);
  const refs = [...html.matchAll(/\b(?:src|href)\s*=\s*"([^"]+)"/g)].map((m) => m[1]);
  for (const ref of refs) {
    if (/^(https?:)?\/\//i.test(ref)) {
      fail(`${rel}: remote resource ${ref}`);
      continue;
    }
    if (/^(data:|#|mailto:)/.test(ref)) continue;
    const target = ref.startsWith('/') ? join(dist, ref) : resolve(dirname(file), ref);
    if (!existsSync(target.split('?')[0])) fail(`${rel}: referenced file not found: ${ref}`);
  }
}

// ---- JS bundles
// Known, unreachable fallbacks inside bundled libraries (global-object detection when neither
// `self` nor `globalThis` exist; setImmediate polyfill string-callback branch). They never
// run in an extension page or worker, and CSP would block them if they did.
const Q = '["\'`]';
const ALLOWED_DYNAMIC = [
  // lodash/core-js style global detection: `freeGlobal || freeSelf || Function('return this')()`
  new RegExp(`\\|\\|\\s*Function\\(${Q}return this${Q}\\)\\(\\)`, 'g'),
  // setImmediate polyfill: only for non-function callbacks, which ExcelJS never passes
  new RegExp(`typeof (\\w+)\\s*!==?\\s*${Q}function${Q}\\s*&&\\s*\\(\\1\\s*=\\s*(?:new\\s+)?Function\\(${Q}${Q}\\s*\\+\\s*\\1\\)\\)`, 'g'),
  // regenerator-runtime: only when globalThis is missing
  new RegExp(`Function\\(${Q}r${Q},\\s*${Q}regeneratorRuntime = r${Q}\\)\\(\\w+\\)`, 'g'),
];
const jsFiles = walk(dist).filter((f) => f.endsWith('.js') || f.endsWith('.mjs'));
let allowedHits = 0;
for (const file of jsFiles) {
  let src = readFileSync(file, 'utf8');
  for (const re of ALLOWED_DYNAMIC) {
    src = src.replace(re, () => {
      allowedHits++;
      return '/*allowed-fallback*/';
    });
  }
  const rel = relative(dist, file);
  if (/(^|[^.\w$])eval\s*\(/.test(src)) fail(`${rel}: eval( found`);
  if (/new\s+Function\s*\(/.test(src)) fail(`${rel}: new Function( found`);
  if (/[^.\w$]Function\s*\(\s*["'`]/.test(src)) fail(`${rel}: Function("…") constructor call found`);
  if (/import\s*\(\s*["'`]https?:/.test(src) || /importScripts\s*\(\s*["'`]https?:/.test(src)) fail(`${rel}: remote code import found`);
}
notes.push(`${jsFiles.length} JS files scanned; ${allowedHits} known unreachable library fallback(s) allow-listed`);

const all = walk(dist).map((f) => relative(dist, f));
notes.push(`${all.length} files in dist/`);

if (errors.length) {
  console.error('dist verification FAILED:');
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
}
console.log('dist verification passed:');
for (const n of notes) console.log(`  ✓ ${n}`);
console.log(`  ✓ manifest OK (MV3), referenced assets present: ${[...referenced].join(', ')}`);
