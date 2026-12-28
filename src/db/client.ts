import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const projectRoot = fileURLToPath(new URL('../../', import.meta.url));
export const defaultDatabasePath = resolve(projectRoot, 'data/conlang.db');

export function openDatabase(path = defaultDatabasePath): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true });
  const db = new DatabaseSync(path);
  if (path !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  }
  db.exec(readFileSync(resolve(projectRoot, 'src/db/schema.sql'), 'utf8'));
  return db;
}

let defaultDatabase: DatabaseSync | undefined;
export function getDatabase(): DatabaseSync {
  return defaultDatabase ??= openDatabase();
}
