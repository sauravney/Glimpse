// Zips dist/ into glimpse-<version>.zip for Chrome Web Store upload.
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const out = resolve(root, `glimpse-${version}.zip`);

rmSync(out, { force: true });
execFileSync('zip', ['-r', '-q', '-X', out, '.'], { cwd: resolve(root, 'dist'), stdio: 'inherit' });
console.log(`✓ Packaged ${out}`);
