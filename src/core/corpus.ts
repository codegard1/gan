import { decode } from './orthography.js';
import type { ConlangStore, StoredCorpusEntry } from './store.js';
import { CorpusEntrySchema, type CorpusEntry, type ResolvedToken } from './types.js';

export type { StoredCorpusEntry } from './store.js';

export function evaluateCorpusEntry(input: CorpusEntry, store: ConlangStore): {
  english: string;
  phonemic: string | null;
  rawScript: string | null;
  interlinearGloss: string | null;
  needsReview: boolean;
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
    const decoded = decode(entry.rawScript, store);
    // A script that can be read several ways is settled once the phonemic line picks one of the readings.
    const settled = entry.phonemic != null && decoded.candidates.includes(entry.phonemic);
    if (decoded.ambiguous && !settled && !issues.includes('Ambiguous orthography')) {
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
    needsReview: Boolean(entry.needsReview || issues.length > 0),
    reviewReason: issues.join('; ') || null
  };
}

export function glossTokens(tokens: ResolvedToken[]): string {
  return tokens.map(token => token.gloss).join(' ');
}

export function listCorpusEntries(store: ConlangStore): StoredCorpusEntry[] {
  return [...store.corpus]
    .sort((a, b) => a.id - b.id)
    .map(entry => ({ ...entry }));
}

export function addCorpusEntry(input: CorpusEntry, store: ConlangStore): number {
  const evaluated = evaluateCorpusEntry(input, store);
  const id = store.allocateId('corpus');
  store.corpus.push({
    id,
    english: evaluated.english,
    phonemic: evaluated.phonemic,
    rawScript: evaluated.rawScript,
    interlinearGloss: evaluated.interlinearGloss,
    needsReview: evaluated.needsReview,
    reviewReason: evaluated.reviewReason,
    createdAt: new Date().toISOString()
  });
  return id;
}

export function updateCorpusEntry(id: number, input: CorpusEntry, store: ConlangStore): boolean {
  const evaluated = evaluateCorpusEntry(input, store);
  const existing = store.corpus.find(item => item.id === id);
  if (!existing) return false;
  existing.english = evaluated.english;
  existing.phonemic = evaluated.phonemic;
  existing.rawScript = evaluated.rawScript;
  existing.interlinearGloss = evaluated.interlinearGloss;
  existing.needsReview = evaluated.needsReview;
  existing.reviewReason = evaluated.reviewReason;
  existing.updatedAt = new Date().toISOString();
  return true;
}

export function deleteCorpusEntry(id: number, store: ConlangStore): boolean {
  const idx = store.corpus.findIndex(item => item.id === id);
  if (idx === -1) return false;
  store.corpus.splice(idx, 1);
  return true;
}
