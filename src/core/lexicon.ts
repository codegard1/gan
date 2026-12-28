import type { DatabaseSync } from 'node:sqlite';
import { getDatabase } from '../db/client.js';
import { generateForm } from './cypher.js';
import { LexiconEntrySchema, type LexiconEntry, type ResolvedToken } from './types.js';

type LexiconRow = {
  gloss: string; phonemic: string; script_form: string | null;
  pos: string; source: string; is_override: number;
};

export type StoredLexiconEntry = {
  id: number;
  gloss: string;
  phonemic: string;
  scriptForm: string | null;
  pos: string;
  isOverride: boolean;
  source: string;
  notes: string | null;
  updatedAt: string;
};

type StoredLexiconRow = LexiconRow & { id: number; notes: string | null; updated_at: string };

function mapStoredRow(row: StoredLexiconRow): StoredLexiconEntry {
  return {
    id: row.id,
    gloss: row.gloss,
    phonemic: row.phonemic,
    scriptForm: row.script_form,
    pos: row.pos,
    isOverride: row.is_override === 1,
    source: row.source,
    notes: row.notes,
    updatedAt: row.updated_at
  };
}

export function findEntry(gloss: string, pos?: string, db: DatabaseSync = getDatabase()): ResolvedToken | undefined {
  const row = db.prepare(`SELECT gloss, phonemic, script_form, pos, source, is_override FROM lexicon
    WHERE gloss = ? AND (? IS NULL OR pos = ?)
    ORDER BY is_override DESC, id ASC LIMIT 1`).get(gloss, pos ?? null, pos ?? null) as LexiconRow | undefined;
  return row && {
    gloss: row.gloss, phonemic: row.phonemic, scriptForm: row.script_form,
    pos: row.pos, source: row.source, isOverride: row.is_override === 1
  };
}

export function resolveWord(gloss: string, pos?: string, db: DatabaseSync = getDatabase()): ResolvedToken {
  return findEntry(gloss, pos, db) ?? {
    gloss, phonemic: generateForm(gloss, pos, db), scriptForm: null,
    pos: pos ?? 'unknown', source: 'cypher', isOverride: false
  };
}

export type LexiconFilter = {
  search?: string;
  pos?: string;
  status?: 'all' | 'manual' | 'backfilled';
  sortBy?: 'gloss' | 'phonemic' | 'pos' | 'source' | 'notes' | 'id';
  sortDir?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
};

export function listLexiconEntries(filter: LexiconFilter = {}, db: DatabaseSync = getDatabase()): StoredLexiconEntry[] {
  const clauses: string[] = [];
  const params: (string | number)[] = [];
  if (filter.search) {
    const like = `%${filter.search}%`;
    clauses.push('(gloss LIKE ? OR phonemic LIKE ? OR COALESCE(notes, \'\') LIKE ?)');
    params.push(like, like, like);
  }
  if (filter.pos) {
    clauses.push('pos = ?');
    params.push(filter.pos);
  }
  if (filter.status === 'manual') {
    clauses.push('is_override = 1');
  } else if (filter.status === 'backfilled') {
    clauses.push("(is_override = 0 OR notes = 'backfilled')");
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const sortColMap: Record<string, string> = {
    id: 'id',
    gloss: 'LOWER(gloss)',
    phonemic: 'LOWER(phonemic)',
    pos: 'LOWER(pos)',
    source: 'LOWER(source)',
    notes: "LOWER(COALESCE(notes, ''))"
  };
  const orderExpr = sortColMap[filter.sortBy ?? 'gloss'] ?? 'LOWER(gloss)';
  const dir = filter.sortDir === 'desc' ? 'DESC' : 'ASC';
  let limitSql = '';
  if (filter.page !== undefined && filter.pageSize !== undefined) {
    const pageSize = Math.max(1, Math.min(500, Math.floor(filter.pageSize)));
    const page = Math.max(1, Math.floor(filter.page));
    limitSql = ` LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;
  }
  const rows = db.prepare(`SELECT id, gloss, phonemic, script_form, pos, is_override, source, notes, updated_at
    FROM lexicon ${where} ORDER BY ${orderExpr} ${dir}, id ASC${limitSql}`).all(...params) as StoredLexiconRow[];
  return rows.map(mapStoredRow);
}

export function countLexiconEntries(filter: Pick<LexiconFilter, 'search' | 'pos' | 'status'> = {}, db: DatabaseSync = getDatabase()): number {
  const clauses: string[] = [];
  const params: (string | number)[] = [];
  if (filter.search) {
    const like = `%${filter.search}%`;
    clauses.push('(gloss LIKE ? OR phonemic LIKE ? OR COALESCE(notes, \'\') LIKE ?)');
    params.push(like, like, like);
  }
  if (filter.pos) {
    clauses.push('pos = ?');
    params.push(filter.pos);
  }
  if (filter.status === 'manual') {
    clauses.push('is_override = 1');
  } else if (filter.status === 'backfilled') {
    clauses.push("(is_override = 0 OR notes = 'backfilled')");
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const row = db.prepare(`SELECT COUNT(*) AS count FROM lexicon ${where}`).get(...params) as { count: number };
  return Number(row.count);
}

export function createLexiconEntry(input: LexiconEntry, db: DatabaseSync = getDatabase()): number {
  const entry = LexiconEntrySchema.parse(input);
  const result = db.prepare(`INSERT INTO lexicon (gloss, phonemic, script_form, pos, is_override, source, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(
      entry.gloss,
      entry.phonemic,
      entry.scriptForm ?? null,
      entry.pos,
      Number(entry.isOverride ?? true),
      entry.source ?? 'manual',
      entry.notes ?? null
    );
  return Number(result.lastInsertRowid);
}

export function updateLexiconEntry(id: number, input: LexiconEntry, db: DatabaseSync = getDatabase()): boolean {
  const entry = LexiconEntrySchema.parse(input);
  const existing = db.prepare('SELECT is_override, source FROM lexicon WHERE id = ?').get(id) as { is_override: number; source: string } | undefined;
  if (!existing) return false;
  const result = db.prepare(`UPDATE lexicon
    SET gloss = ?, phonemic = ?, script_form = ?, pos = ?, is_override = ?, source = ?, notes = ?, updated_at = datetime('now')
    WHERE id = ?`)
    .run(
      entry.gloss,
      entry.phonemic,
      entry.scriptForm ?? null,
      entry.pos,
      entry.isOverride === undefined ? existing.is_override : Number(entry.isOverride),
      entry.source ?? existing.source,
      entry.notes ?? null,
      id
    );
  return Number(result.changes) > 0;
}

export function deleteLexiconEntry(id: number, db: DatabaseSync = getDatabase()): boolean {
  const result = db.prepare('DELETE FROM lexicon WHERE id = ?').run(id);
  return Number(result.changes) > 0;
}

export function upsertManualEntry(input: LexiconEntry, db: DatabaseSync = getDatabase()): void {
  const entry = LexiconEntrySchema.parse(input);
  const existing = db.prepare('SELECT id FROM lexicon WHERE gloss = ? AND pos = ? AND is_override = 1 ORDER BY id LIMIT 1')
    .get(entry.gloss, entry.pos) as { id: number } | undefined;
  if (existing) {
    db.prepare(`UPDATE lexicon SET phonemic = ?, script_form = ?, notes = ?, source = 'manual',
      updated_at = datetime('now') WHERE id = ?`)
      .run(entry.phonemic, entry.scriptForm ?? null, entry.notes ?? null, existing.id);
  } else {
    db.prepare(`INSERT INTO lexicon (gloss, phonemic, script_form, pos, is_override, source, notes)
      VALUES (?, ?, ?, ?, 1, 'manual', ?)`)
      .run(entry.gloss, entry.phonemic, entry.scriptForm ?? null, entry.pos, entry.notes ?? null);
  }
}
