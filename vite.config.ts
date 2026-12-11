import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// Builds a self-contained, loadable-unpacked extension into dist/.
// - public/ (manifest.json, icons) is copied verbatim to dist/
// - HTML entry points: workspace.html, popup.html
// - background service worker is emitted at a stable path: dist/background.js
export default defineConfig({
  plugins: [react()],
  base: './',
  resolve: {
    alias: {
      // Browser build of ExcelJS (bundles JSZip; excludes the Node-only stream/file deps).
      exceljs: resolve(__dirname, 'node_modules/exceljs/dist/exceljs.bare.min.js'),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'chrome116',
    sourcemap: false,
    modulePreload: { polyfill: false },
    chunkSizeWarningLimit: 4000,
    rollupOptions: {
      input: {
        workspace: resolve(__dirname, 'workspace.html'),
        popup: resolve(__dirname, 'popup.html'),
        background: resolve(__dirname, 'src/background/background.ts'),
      },
      output: {
        entryFileNames: (chunk) => (chunk.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js'),
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
  worker: {
    format: 'es',
  },
});
