import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = resolve(root, 'node_modules/monaco-editor/min/vs');
const dest = resolve(root, 'public/monaco/vs');

if (!existsSync(src)) {
  console.warn(`[copy-monaco] Source not found: ${src}`);
  process.exit(0);
}

rmSync(dest, { recursive: true, force: true });
mkdirSync(dirname(dest), { recursive: true });
cpSync(src, dest, { recursive: true });
console.log('[copy-monaco] Copied monaco-editor/min/vs -> public/monaco/vs');
