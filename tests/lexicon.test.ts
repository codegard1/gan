import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../src/db/client.js';
import { resolveWord, upsertManualEntry } from '../src/core/lexicon.js';

describe('lexicon precedence', () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = openDatabase(':memory:');
    db.exec("INSERT INTO cypher_rules (rule_type, pattern, replacement) VALUES ('char_map', 'a', 'o')");
  });
  afterEach(() => db.close());

  it('prefers manual overrides to stored and generated forms', () => {
    db.exec("INSERT INTO lexicon (gloss, phonemic, is_override, source) VALUES ('cat', 'stored', 0, 'cypher')");
    expect(resolveWord('cat', undefined, db).phonemic).toBe('stored');
    upsertManualEntry({ gloss: 'cat', phonemic: 'manual' }, db);
    expect(resolveWord('cat', undefined, db)).toMatchObject({ phonemic: 'manual', isOverride: true, source: 'manual' });
    upsertManualEntry({ gloss: 'cat', phonemic: 'updated' }, db);
    expect(resolveWord('cat', undefined, db).phonemic).toBe('updated');
    expect(resolveWord('rat', undefined, db)).toMatchObject({ phonemic: 'rot', isOverride: false, source: 'cypher' });
  });
});
