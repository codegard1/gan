import type { DatabaseSync } from 'node:sqlite';
import { getDatabase } from '../db/client.js';
import { generateForm } from './cypher.js';
import { LexiconEntrySchema, type LexiconEntry, type ResolvedToken } from './types.js';

type LexiconRow = {
  gloss: string; phonemic: string; script_form: string | null;
  pos: string; source: string; is_override: number;
};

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
