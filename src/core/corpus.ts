import type { DatabaseSync } from 'node:sqlite';
import { getDatabase } from '../db/client.js';
import { CorpusEntrySchema, type CorpusEntry, type ResolvedToken } from './types.js';
import { decode } from './orthography.js';

export function glossTokens(tokens: ResolvedToken[]): string {
  return tokens.map(token => token.gloss).join(' ');
}

export function addCorpusEntry(input: CorpusEntry, db: DatabaseSync = getDatabase()): number {
  const entry = CorpusEntrySchema.parse(input);
  const issues: string[] = [];
  if (entry.reviewReason) issues.push(entry.reviewReason);
  if (entry.rawScript != null) {
    const decoded = decode(entry.rawScript, db);
    if (decoded.ambiguous) issues.push('Ambiguous orthography');
    if (entry.phonemic != null && !decoded.candidates.includes(entry.phonemic)) {
      issues.push('Script and phonemic transcription conflict');
    }
  }
  const result = db.prepare(`INSERT INTO corpus
    (english, phonemic, raw_script, interlinear_gloss, needs_review, review_reason)
    VALUES (?, ?, ?, ?, ?, ?)`).run(entry.english, entry.phonemic ?? null, entry.rawScript ?? null,
    entry.interlinearGloss ?? null, Number(entry.needsReview || issues.length > 0), issues.join('; ') || null);
  return Number(result.lastInsertRowid);
}
