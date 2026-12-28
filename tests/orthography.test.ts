import { beforeEach, describe, expect, it } from 'vitest';
import { createStore, type ConlangStore } from '../src/core/store.js';
import { checkRoundTrip, createOrthoRule, decode, encode } from '../src/core/orthography.js';

describe('orthography', () => {
  let store: ConlangStore;

  beforeEach(() => {
    store = createStore();
    createOrthoRule({ phonemicSeq: 'a', scriptSeq: 'α' }, store);
    createOrthoRule({ phonemicSeq: 'b', scriptSeq: 'β' }, store);
  });

  it('round trips and preserves unmapped characters', () => {
    expect(encode('ab!', store)).toEqual({ script: 'αβ!', warnings: [] });
    expect(decode('αβ!', store)).toEqual({ candidates: ['ab!'], ambiguous: false });
    expect(checkRoundTrip('ab!', store)).toEqual({ ok: true, script: 'αβ!', decoded: ['ab!'] });
  });

  it('reports all distinct readings of a homograph', () => {
    createOrthoRule({ phonemicSeq: 'e', scriptSeq: 'α' }, store);
    expect(decode('α', store)).toEqual({ candidates: ['a', 'e'], ambiguous: true });
    expect(encode('a', store).warnings).not.toHaveLength(0);
    expect(checkRoundTrip('a', store).ok).toBe(false);
  });

  it('respects phonemic context and preserves unmatched script', () => {
    createOrthoRule({ phonemicSeq: 'c', scriptSeq: 'χ', contextLeft: 'b' }, store);
    expect(encode('bc', store).script).toBe('βχ');
    expect(decode('βχ', store).candidates).toEqual(['bc']);
    expect(decode('χ', store).candidates).toEqual(['χ']);
  });
});
