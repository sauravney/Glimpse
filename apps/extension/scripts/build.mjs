// Builds the extension into dist/ (load it via chrome://extensions → "Load unpacked").
//
//   1. popup.html + background service worker (ES module)  — one Vite build
//   2. content script as a single self-contained IIFE      — MV3 content scripts can't be ES modules
//   3. manifest.json generated from package.json + env
//
// Env:
//   GLIMPSE_API_URL   API base URL baked into the build (default http://localhost:8787)
//   --watch           rebuild on change
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createManifest } from './manifest.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'dist');
const watch = process.argv.includes('--watch');
const mode = watch ? 'development' : 'production';
const apiBaseUrl = (process.env.GLIMPSE_API_URL ?? 'http://localhost:8787').replace(/\/+$/, '');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));

try {
  new URL(apiBaseUrl);
} catch {
  throw new Error(`GLIMPSE_API_URL is not a valid URL: ${apiBaseUrl}`);
}

const define = {
  __API_BASE_URL__: JSON.stringify(apiBaseUrl),
  'process.env.NODE_ENV': JSON.stringify(mode),
};

const shared = {
  configFile: false,
  root,
  mode,
  define,
  plugins: [react()],
  logLevel: 'info',
};

// Builds write into a pre-cleaned dist/ and never empty it themselves, so the
// two builds (and the manifest) can coexist — also in --watch mode.
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
writeFileSync(
  resolve(outDir, 'manifest.json'),
  JSON.stringify(createManifest({ version: pkg.version, apiBaseUrl }), null, 2),
);

const common = {
  outDir,
  emptyOutDir: false,
  target: 'chrome116',
  sourcemap: watch ? 'inline' : false,
  minify: !watch,
  watch: watch ? {} : null,
};

await build({
  ...shared,
  build: {
    ...common,
    modulePreload: false,
    rolldownOptions: {
      input: {
        popup: resolve(root, 'popup.html'),
        background: resolve(root, 'src/background/index.ts'),
      },
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
});

await build({
  ...shared,
  publicDir: false,
  build: {
    ...common,
    lib: {
      entry: resolve(root, 'src/content/index.tsx'),
      formats: ['iife'],
      name: 'GlimpseContent',
      fileName: () => 'content.js',
    },
  },
});

if (!watch) console.log(`\n✓ Extension built to ${outDir} (API: ${apiBaseUrl})`);
