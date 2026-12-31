import { describe, expect, it } from 'vitest';
import { getGrammarSpec, saveGrammarSpec } from '../src/core/grammar.js';
import { seedStore } from '../src/core/seeds.js';
import { createStore } from '../src/core/store.js';
import { GrammarSpecSchema, type GrammarSpec } from '../src/core/types.js';
import { assessPhenomena, ENGLISH_PHENOMENA } from '../src/engine/english-phenomena.js';

describe('English checklist', () => {
  it('has unique ids and an example for every entry', () => {
    expect(new Set(ENGLISH_PHENOMENA.map(p => p.id)).size).toBe(ENGLISH_PHENOMENA.length);
    expect(ENGLISH_PHENOMENA.every(p => p.example.length > 0 && p.explain.length > 0)).toBe(true);
  });

  it('translates every example without error and sorts it into a status', () => {
    const store = createStore();
    seedStore({ store, reset: true });
    const results = assessPhenomena(store);
    expect(results.filter(r => r.error)).toEqual([]);
    const status = (id: string) => results.find(r => r.phenomenon.id === id)?.status;
    expect(status('past_irregular')).toBe('needs_rule');
    expect(status('plural')).toBe('needs_rule');
    expect(status('do_support')).toBe('mapped');
    expect(status('relative')).toBe('unanalysed');
    // Every feature the catalogue promises is one the analyser really produces.
    // Negation is the exception: with no rule, "not" survives as a word rather than as a feature.
    const negative = (features: string[]) => features.filter(f => f !== 'polarity=negative');
    for (const r of results.filter(x => x.phenomenon.handling === 'feature' && negative(x.phenomenon.features ?? []).length > 0)) {
      expect(r.status, r.phenomenon.example).toBe('needs_rule');
      expect(r.missing.length, r.phenomenon.example).toBe(negative(r.phenomenon.features!).length);
    }
    expect(status('negation')).toBe('mapped');
    expect(results.find(r => r.phenomenon.id === 'negation')!.gloss).toContain('not');
  });

  it('moves an entry to mapped once a rule covers it', () => {
    const store = createStore();
    seedStore({ store, reset: true });
    saveGrammarSpec(GrammarSpecSchema.parse({
      ...getGrammarSpec(store),
      morphology: { rules: [{ category: 'tense', value: 'past', appliesTo: ['verb', 'copula'], realization: 'particle_before', form: 'ba' }] }
    }) as GrammarSpec, store);
    const results = assessPhenomena(store);
    const past = results.find(r => r.phenomenon.id === 'past_irregular')!;
    expect(past.status).toBe('mapped');
    expect(past.phonemic).toBe('ba zaa a se tsoou');
    // Tense is covered but aspect is not, so the combined example still needs a rule.
    expect(results.find(r => r.phenomenon.id === 'past_progressive')!.missing).toEqual(['aspect=progressive on verb']);
  });
});
