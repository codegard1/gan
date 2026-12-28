import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../src/db/client.js';
import { backfillLexicon } from '../src/core/backfill.js';
import { encodeFast, segmentScriptGlyphs } from '../src/core/orthography.js';
import { seedDatabase } from '../src/core/seeds.js';
import { translateSentence } from '../src/engine/translator.js';

describe('backfill, NLP translator upgrades, provenance metrics, and glyph segmentation', () => {
  let db: DatabaseSync;

  beforeEach(() => {
    db = openDatabase(':memory:');
    seedDatabase({ db, reset: true });
  });

  afterEach(() => db.close());

  it('backfills common English words tagged with "backfilled" and proper POS without overriding manual entries', () => {
    const initialBackfilled = Number(
      (db.prepare("SELECT COUNT(*) AS count FROM lexicon WHERE notes = 'backfilled'").get() as { count: number }).count
    );
    const res = backfillLexicon({ targetCount: 150, db });
    expect(res.inserted).toBe(150);

    const backfilled = db.prepare("SELECT gloss, pos, is_override, source, notes FROM lexicon WHERE notes = 'backfilled'").all() as {
      gloss: string; pos: string; is_override: number; source: string; notes: string;
    }[];
    expect(backfilled).toHaveLength(initialBackfilled + 150);
    expect(backfilled.every(r => r.is_override === 0 && r.source === 'cypher' && r.notes === 'backfilled')).toBe(true);

    // Manual override for "want" must remain untouched
    const want = db.prepare("SELECT phonemic, pos, is_override FROM lexicon WHERE gloss = 'want'").get() as {
      phonemic: string; pos: string; is_override: number;
    };
    expect(want).toEqual({ phonemic: 'mot', pos: 'verb', is_override: 1 });
  });

  it('lemmatizes inflections, expands contractions, handles synthetic comparatives, and computes provenance metrics', () => {
    backfillLexicon({ targetCount: 200, db });

    // Inflected verb + plural noun -> manual overrides!
    const inflected = translateSentence('I wanted the red balls', { mood: 'auto' }, db);
    expect(inflected.surface).toBe('Mot a se kerr rab');
    expect(inflected.metrics.manualPct).toBeGreaterThan(50);
    expect(inflected.metrics.cypherPct).toBe(0);

    // Synthetic comparative ("redder" -> "tso-rab")
    const synth = translateSentence('I see the redder moon', { mood: 'auto' }, db);
    expect(synth.phonemic).toBe('zaa a se tsoou tso-rab');
    expect(synth.metrics.grammarUnits).toBeGreaterThan(0);

    // Contraction + infinitive ("Don't you want to see the sun?")
    const contr = translateSentence("Don't you want to see the sun?", { mood: 'auto' }, db);
    expect(contr.mood).toBe('interrogative');
    expect(contr.layer2.events.some(e => e.rule === 'expand_contraction')).toBe(true);
    expect(contr.layer2.events.some(e => e.rule === 'infinitive_marker')).toBe(true);

    // Provenance meter catches backfilled cypher words
    const mixed = translateSentence('I help the important friend', { mood: 'auto' }, db);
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
