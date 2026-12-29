import { beforeEach, describe, expect, it } from 'vitest';
import { createCypherRule } from '../src/core/cypher.js';
import { createLexiconEntry, resolveWord, upsertManualEntry } from '../src/core/lexicon.js';
import { createStore, type ConlangStore } from '../src/core/store.js';

describe('lexicon precedence', () => {
  let store: ConlangStore;

  beforeEach(() => {
    store = createStore();
    createCypherRule({ ruleType: 'char_map', pattern: 'a', replacement: 'o' }, store);
  });

  it('prefers manual overrides to stored and generated forms', () => {
    createLexiconEntry({ gloss: 'cat', phonemic: 'stored', isOverride: false, source: 'cypher' }, store);
    expect(resolveWord('cat', undefined, store).phonemic).toBe('stored');
    upsertManualEntry({ gloss: 'cat', phonemic: 'manual' }, store);
    expect(resolveWord('cat', undefined, store)).toMatchObject({ phonemic: 'manual', isOverride: true, source: 'manual' });
    upsertManualEntry({ gloss: 'cat', phonemic: 'updated' }, store);
    expect(resolveWord('cat', undefined, store).phonemic).toBe('updated');
    expect(resolveWord('rat', undefined, store)).toMatchObject({ phonemic: 'rot', isOverride: false, source: 'cypher' });
  });
});
