import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../src/db/client.js';
import { checkRoundTrip, decode, encode } from '../src/core/orthography.js';

describe('orthography', () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = openDatabase(':memory:');
    db.exec("INSERT INTO ortho_rules (phonemic_seq, script_seq) VALUES ('a', 'α'), ('b', 'β')");
  });
  afterEach(() => db.close());

  it('round trips and preserves unmapped characters', () => {
    expect(encode('ab!', db)).toEqual({ script: 'αβ!', warnings: [] });
    expect(decode('αβ!', db)).toEqual({ candidates: ['ab!'], ambiguous: false });
    expect(checkRoundTrip('ab!', db)).toEqual({ ok: true, script: 'αβ!', decoded: ['ab!'] });
  });

  it('reports all distinct readings of a homograph', () => {
    db.exec("INSERT INTO ortho_rules (phonemic_seq, script_seq) VALUES ('e', 'α')");
    expect(decode('α', db)).toEqual({ candidates: ['a', 'e'], ambiguous: true });
    expect(encode('a', db).warnings).not.toHaveLength(0);
    expect(checkRoundTrip('a', db).ok).toBe(false);
  });

  it('respects phonemic context and preserves unmatched script', () => {
    db.exec("INSERT INTO ortho_rules (phonemic_seq, script_seq, context_left) VALUES ('c', 'χ', 'b')");
    expect(encode('bc', db).script).toBe('βχ');
    expect(decode('βχ', db).candidates).toEqual(['bc']);
    expect(decode('χ', db).candidates).toEqual(['χ']);
  });
});
