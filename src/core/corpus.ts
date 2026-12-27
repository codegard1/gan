import type { DatabaseSync } from 'node:sqlite';
import { getDatabase } from '../db/client.js';
import { CorpusEntrySchema, type CorpusEntry, type ResolvedToken } from './types.js';

export function glossTokens(tokens: ResolvedToken[]): string {
  return tokens.map(token => token.gloss).join(' ');
}

export function addCorpusEntry(input: CorpusEntry, db: DatabaseSync = getDatabase()): number {
  const entry = CorpusEntrySchema.parse(input);
  const result = db.prepare(`INSERT INTO corpus
    (english, phonemic, raw_script, interlinear_gloss, needs_review, review_reason)
    VALUES (?, ?, ?, ?, ?, ?)`).run(entry.english, entry.phonemic ?? null, entry.rawScript ?? null,
    entry.interlinearGloss ?? null, Number(entry.needsReview), entry.reviewReason ?? null);
  return Number(result.lastInsertRowid);
}
