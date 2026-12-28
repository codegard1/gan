import type { DatabaseSync } from 'node:sqlite';
import { getDatabase } from '../db/client.js';
import { CorpusEntrySchema, type CorpusEntry, type ResolvedToken } from './types.js';
import { decode } from './orthography.js';

export type StoredCorpusEntry = {
  id: number;
  english: string;
  phonemic: string | null;
  rawScript: string | null;
  interlinearGloss: string | null;
  needsReview: boolean;
  reviewReason: string | null;
  createdAt: string;
};

type CorpusRow = {
  id: number;
  english: string;
  phonemic: string | null;
  raw_script: string | null;
  interlinear_gloss: string | null;
  needs_review: number;
  review_reason: string | null;
  created_at: string;
};

function evaluateCorpusEntry(input: CorpusEntry, db: DatabaseSync): {
  english: string;
  phonemic: string | null;
  rawScript: string | null;
  interlinearGloss: string | null;
  needsReview: number;
  reviewReason: string | null;
} {
  const entry = CorpusEntrySchema.parse(input);
  const issues: string[] = [];
  if (entry.reviewReason) {
    for (const part of entry.reviewReason.split('; ')) {
      const trimmed = part.trim();
      if (trimmed && !issues.includes(trimmed)) issues.push(trimmed);
    }
  }
  if (entry.rawScript != null) {
    const decoded = decode(entry.rawScript, db);
    if (decoded.ambiguous && !issues.includes('Ambiguous orthography')) {
      issues.push('Ambiguous orthography');
    }
    if (entry.phonemic != null && !decoded.candidates.includes(entry.phonemic) && !issues.includes('Script and phonemic transcription conflict')) {
      issues.push('Script and phonemic transcription conflict');
    }
  }
  return {
    english: entry.english,
    phonemic: entry.phonemic ?? null,
    rawScript: entry.rawScript ?? null,
    interlinearGloss: entry.interlinearGloss ?? null,
    needsReview: Number(entry.needsReview || issues.length > 0),
    reviewReason: issues.join('; ') || null
  };
}

export function glossTokens(tokens: ResolvedToken[]): string {
  return tokens.map(token => token.gloss).join(' ');
}

export function listCorpusEntries(db: DatabaseSync = getDatabase()): StoredCorpusEntry[] {
  const rows = db.prepare(`SELECT id, english, phonemic, raw_script, interlinear_gloss, needs_review, review_reason, created_at
    FROM corpus ORDER BY id ASC`).all() as CorpusRow[];
  return rows.map(row => ({
    id: row.id,
    english: row.english,
    phonemic: row.phonemic,
    rawScript: row.raw_script,
    interlinearGloss: row.interlinear_gloss,
    needsReview: row.needs_review === 1,
    reviewReason: row.review_reason,
    createdAt: row.created_at
  }));
}

export function addCorpusEntry(input: CorpusEntry, db: DatabaseSync = getDatabase()): number {
  const evaluated = evaluateCorpusEntry(input, db);
  const result = db.prepare(`INSERT INTO corpus
    (english, phonemic, raw_script, interlinear_gloss, needs_review, review_reason)
    VALUES (?, ?, ?, ?, ?, ?)`).run(
    evaluated.english,
    evaluated.phonemic,
    evaluated.rawScript,
    evaluated.interlinearGloss,
    evaluated.needsReview,
    evaluated.reviewReason
  );
  return Number(result.lastInsertRowid);
}

export function updateCorpusEntry(id: number, input: CorpusEntry, db: DatabaseSync = getDatabase()): boolean {
  const evaluated = evaluateCorpusEntry(input, db);
  const result = db.prepare(`UPDATE corpus
    SET english = ?, phonemic = ?, raw_script = ?, interlinear_gloss = ?, needs_review = ?, review_reason = ?
    WHERE id = ?`).run(
    evaluated.english,
    evaluated.phonemic,
    evaluated.rawScript,
    evaluated.interlinearGloss,
    evaluated.needsReview,
    evaluated.reviewReason,
    id
  );
  return Number(result.changes) > 0;
}

export function deleteCorpusEntry(id: number, db: DatabaseSync = getDatabase()): boolean {
  const result = db.prepare('DELETE FROM corpus WHERE id = ?').run(id);
  return Number(result.changes) > 0;
}
