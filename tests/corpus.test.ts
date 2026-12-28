import { expect, it } from 'vitest';
import { addCorpusEntry } from '../src/core/corpus.js';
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
