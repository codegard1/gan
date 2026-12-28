import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function resolveProjectRoot(): string {
  const cwd = process.cwd();
  if (existsSync(resolve(cwd, 'src/db/schema.sql'))) return cwd;
  try {
    const dir = dirname(fileURLToPath(import.meta.url));
    return resolve(dir, '..', '..');
  } catch {
    return cwd;
  }
}

export const projectRoot = resolveProjectRoot();
export const defaultDatabasePath = resolve(projectRoot, 'data/conlang.db');

export function openDatabase(path = defaultDatabasePath): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true });
  const db = new DatabaseSync(path);
  if (path !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  }
  db.exec(readFileSync(resolve(projectRoot, 'src/db/schema.sql'), 'utf8'));
  // Ensure glyph_url column exists on pre-existing databases
  const orthoCols = db.prepare('PRAGMA table_info(ortho_rules)').all() as { name: string }[];
  if (!orthoCols.some(col => col.name === 'glyph_url')) {
    db.exec('ALTER TABLE ortho_rules ADD COLUMN glyph_url TEXT;');
  }
  return db;
}

let defaultDatabase: DatabaseSync | undefined;
export function getDatabase(): DatabaseSync {
  return defaultDatabase ??= openDatabase();
}
