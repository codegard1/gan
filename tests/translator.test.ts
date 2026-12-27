import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../src/db/client.js';
import { upsertManualEntry } from '../src/core/lexicon.js';
import { translateGlossesToConlang } from '../src/engine/translator.js';

describe('translator', () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = openDatabase(':memory:');
    db.exec("INSERT INTO ortho_rules (phonemic_seq, script_seq) VALUES ('a', 'α')");
    upsertManualEntry({ gloss: 'sun', phonemic: 'sa' }, db);
    upsertManualEntry({ gloss: 'see', phonemic: 'ma' }, db);
  });
  afterEach(() => db.close());

  it('resolves and translates a sequence', () => {
    expect(translateGlossesToConlang(['sun', 'see'], db)).toMatchObject({
      phonemic: 'sa ma', script: 'sα mα', grammarIssues: [], orthoWarnings: []
    });
  });

  it('gives full-sentence and script overrides priority', () => {
    upsertManualEntry({ gloss: 'sun see', phonemic: 'idiom', scriptForm: 'SPECIAL' }, db);
    expect(translateGlossesToConlang(['sun', 'see'], db)).toMatchObject({
      phonemic: 'idiom', script: 'SPECIAL', tokens: [{ isOverride: true }]
    });
  });
});
