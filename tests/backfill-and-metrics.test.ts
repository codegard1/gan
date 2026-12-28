import { beforeEach, describe, expect, it } from 'vitest';
import { backfillLexicon } from '../src/core/backfill.js';
import { encodeFast, segmentScriptGlyphs } from '../src/core/orthography.js';
import { seedStore } from '../src/core/seeds.js';
import { createStore, type ConlangStore } from '../src/core/store.js';
import { translateSentence } from '../src/engine/translator.js';

describe('backfill, NLP translator upgrades, provenance metrics, and glyph segmentation', () => {
  let store: ConlangStore;

  beforeEach(() => {
    store = createStore();
    seedStore({ store, reset: true });
  });

  it('backfills common English words tagged with "backfilled" and proper POS without overriding manual entries', () => {
    const initialBackfilled = store.lexicon.filter(r => r.notes === 'backfilled').length;
    const res = backfillLexicon({ targetCount: 150, store });
    expect(res.inserted).toBe(150);

    const backfilled = store.lexicon.filter(r => r.notes === 'backfilled');
    expect(backfilled).toHaveLength(initialBackfilled + 150);
    expect(backfilled.every(r => r.isOverride === false && r.source === 'cypher' && r.notes === 'backfilled')).toBe(true);

    // Manual override for "want" must remain untouched
    const want = store.lexicon.find(r => r.gloss === 'want');
    expect(want).toMatchObject({ phonemic: 'mot', pos: 'verb', isOverride: true });
  });

  it('lemmatizes inflections, expands contractions, handles synthetic comparatives, and computes provenance metrics', () => {
    backfillLexicon({ targetCount: 200, store });

    // Manual override for past-tense "wanted" ("ba mot") + plural noun "balls" -> manual overrides!
    const inflected = translateSentence('I wanted the red balls', { mood: 'auto' }, store);
    expect(inflected.surface).toBe('Ba mot a se kerr rab');
    expect(inflected.metrics.manualPct).toBeGreaterThan(50);
    expect(inflected.metrics.cypherPct).toBe(0);

    // Synthetic comparative ("redder" -> "tso-rab")
    const synth = translateSentence('I see the redder moon', { mood: 'auto' }, store);
    expect(synth.phonemic).toBe('zaa a se tsoou tso-rab');
    expect(synth.metrics.grammarUnits).toBeGreaterThan(0);

    // Contraction + infinitive ("Don't you want to see the sun?")
    const contr = translateSentence("Don't you want to see the sun?", { mood: 'auto' }, store);
    expect(contr.mood).toBe('interrogative');
    expect(contr.layer2.events.some(e => e.rule === 'expand_contraction')).toBe(true);
    expect(contr.layer2.events.some(e => e.rule === 'infinitive_marker')).toBe(true);

    // Provenance meter catches backfilled cypher words
    const mixed = translateSentence('I help the important friend', { mood: 'auto' }, store);
    expect(mixed.metrics.cypherUnits).toBeGreaterThan(0);
    expect(mixed.metrics.backfilledWords).toBeGreaterThan(0);
    expect(mixed.metrics.manualUnits + mixed.metrics.grammarUnits + mixed.metrics.patternUnits + mixed.metrics.cypherUnits)
      .toBe(mixed.metrics.totalUnits);
  });

  it('segments orthography strings into image glyph runs and supports fast batch encoding', () => {
    const rules = [
      { phonemicSeq: 'a', scriptSeq: 'α', priority: 100, direction: 'both' as const, glyphUrl: '/glyphs/a.svg' },
      { phonemicSeq: 'u', scriptSeq: 'υ', priority: 100, direction: 'both' as const, glyphUrl: '/glyphs/u.svg' }
    ];
    expect(encodeFast('suna', rules)).toBe('sυnα');
    const segs = segmentScriptGlyphs('sυnα', rules);
    expect(segs).toEqual([
      { text: 's', glyphUrl: null, phonemicSeq: null },
      { text: 'υ', glyphUrl: '/glyphs/u.svg', phonemicSeq: 'u' },
      { text: 'n', glyphUrl: null, phonemicSeq: null },
      { text: 'α', glyphUrl: '/glyphs/a.svg', phonemicSeq: 'a' }
    ]);
  });
});
