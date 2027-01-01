import { expect, it } from 'vitest';
import { addCorpusEntry, updateCorpusEntry } from '../src/core/corpus.js';
import { createOrthoRule } from '../src/core/orthography.js';
import { createStore } from '../src/core/store.js';

it('flags ambiguous and conflicting corpus transcriptions', () => {
  const store = createStore();
  createOrthoRule({ phonemicSeq: 'a', scriptSeq: 'x' }, store);
  createOrthoRule({ phonemicSeq: 'b', scriptSeq: 'x' }, store);
  const id = addCorpusEntry({ english: 'example', phonemic: 'c', rawScript: 'x' }, store);
  const entry = store.corpus.find(c => c.id === id);
  expect(entry).toMatchObject({
    needsReview: true,
    reviewReason: 'Ambiguous orthography; Script and phonemic transcription conflict'
  });
});

it('treats an ambiguous script as settled once the phonemic line picks a reading, and dates the save', () => {
  const store = createStore();
  createOrthoRule({ phonemicSeq: 'a', scriptSeq: 'x' }, store);
  createOrthoRule({ phonemicSeq: 'b', scriptSeq: 'x' }, store);
  const id = addCorpusEntry({ english: 'example', rawScript: 'x' }, store);
  const entry = store.corpus.find(c => c.id === id)!;
  expect(entry).toMatchObject({ needsReview: true, reviewReason: 'Ambiguous orthography' });
  expect(entry.updatedAt).toBeUndefined();

  // Approving: same script, a phonemic line that is one of its readings.
  expect(updateCorpusEntry(id, { english: 'example', phonemic: 'b', rawScript: 'x', needsReview: false, reviewReason: null }, store)).toBe(true);
  expect(entry).toMatchObject({ needsReview: false, reviewReason: null, rawScript: 'x', phonemic: 'b' });
  expect(typeof entry.updatedAt).toBe('string');
});
