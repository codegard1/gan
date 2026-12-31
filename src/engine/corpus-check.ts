import type { ConlangStore } from '../core/store.js';
import { translateSentence } from './translator.js';

export type CorpusCheckRow = {
  id: number;
  english: string;
  expected: string;
  actual: string;
  pass: boolean;
  error: string | null;
  unmarked: string[];
};

export type CorpusCheckReport = {
  checked: number;
  passed: number;
  skipped: number;
  rows: CorpusCheckRow[];
};

function normalize(text: string): string {
  return text.toLowerCase().replace(/[?!.,;:]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Translate every corpus sentence that has a reference transcription and compare.
 * The corpus doubles as a regression suite: add a sentence you know is right, and
 * any later rule change that breaks it shows up here.
 */
export function checkCorpus(store: ConlangStore): CorpusCheckReport {
  const rows: CorpusCheckRow[] = [];
  let skipped = 0;
  for (const entry of store.corpus) {
    if (!entry.phonemic || entry.needsReview) {
      skipped += 1;
      continue;
    }
    try {
      const result = translateSentence(entry.english, { mood: 'auto' }, store);
      rows.push({
        id: entry.id,
        english: entry.english,
        expected: entry.phonemic,
        actual: result.phonemic,
        pass: normalize(result.phonemic) === normalize(entry.phonemic),
        error: null,
        unmarked: result.unmarkedFeatures
      });
    } catch (error) {
      rows.push({
        id: entry.id,
        english: entry.english,
        expected: entry.phonemic,
        actual: '',
        pass: false,
        error: (error as Error).message,
        unmarked: []
      });
    }
  }
  return { checked: rows.length, passed: rows.filter(r => r.pass).length, skipped, rows };
}
