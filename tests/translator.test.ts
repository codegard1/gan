import { beforeEach, describe, expect, it } from 'vitest';
import { upsertManualEntry } from '../src/core/lexicon.js';
import { createOrthoRule } from '../src/core/orthography.js';
import { createStore, type ConlangStore } from '../src/core/store.js';
import { translateGlossesToConlang } from '../src/engine/translator.js';

describe('translator', () => {
  let store: ConlangStore;

  beforeEach(() => {
    store = createStore();
    createOrthoRule({ phonemicSeq: 'a', scriptSeq: 'α' }, store);
    upsertManualEntry({ gloss: 'sun', phonemic: 'sa' }, store);
    upsertManualEntry({ gloss: 'see', phonemic: 'ma' }, store);
  });

  it('resolves and translates a sequence', () => {
    expect(translateGlossesToConlang(['sun', 'see'], store)).toMatchObject({
      phonemic: 'sa ma', script: 'sα mα', grammarIssues: [], orthoWarnings: []
    });
  });

  it('gives full-sentence and script overrides priority', () => {
    upsertManualEntry({ gloss: 'sun see', phonemic: 'idiom', scriptForm: 'SPECIAL' }, store);
    expect(translateGlossesToConlang(['sun', 'see'], store)).toMatchObject({
      phonemic: 'idiom', script: 'SPECIAL', tokens: [{ isOverride: true }]
    });
  });
});
