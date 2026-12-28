import { beforeEach, describe, expect, it } from 'vitest';
import { generateForm, traceCypherForm } from '../src/core/cypher.js';
import { seedStore } from '../src/core/seeds.js';
import { createStore, type ConlangStore } from '../src/core/store.js';
import { translateSentence } from '../src/engine/translator.js';

describe('Gan grammar and cypher engine', () => {
  let store: ConlangStore;

  beforeEach(() => {
    store = createStore();
    seedStore({ store, reset: true });
  });

  it('applies equal-priority char_map rules simultaneously and matches suffix patterns', () => {
    expect(generateForm('sun', undefined, store)).toBe('znu');
    expect(generateForm('walking', undefined, store)).toBe('tserkya');

    const trace = traceCypherForm('walking', undefined, store);
    expect(trace.tiers).toHaveLength(1);
    const suffixSpan = trace.tiers[0].spans.find(s => s.rule?.ruleType === 'suffix');
    expect(suffixSpan).toMatchObject({ inputText: 'ing', outputText: 'ya' });
  });

  it('translates declarative VSO sentences with se + N + Adj and omitted copula', () => {
    const res = translateSentence('I want the red ball', { mood: 'auto' }, store);
    expect(res.mood).toBe('declarative');
    expect(res.phonemic).toBe('mot a se kerr rab');
    expect(res.surface).toBe('Mot a se kerr rab');
    expect(res.interlinearGloss).toBe('want I the ball red');
  });

  it('translates interrogative sentences stripping Do and inserting eb copula', () => {
    const res = translateSentence('Do you want the red ball?', { mood: 'auto' }, store);
    expect(res.mood).toBe('interrogative');
    expect(res.phonemic).toBe('mot ae eb se kerr rab?');
    expect(res.surface).toBe('Mot ae eb se kerr rab?');
    expect(res.interlinearGloss).toBe('want you [INT] the ball red');
    expect(res.layer2.events.some(e => e.rule === 'strip_question_aux')).toBe(true);
  });

  it('inserts subjunctive copula at separating V-S phrase from object', () => {
    const res = translateSentence('I want the red ball', { mood: 'subjunctive' }, store);
    expect(res.mood).toBe('subjunctive');
    expect(res.surface).toBe('Mot a at se kerr rab');
    expect(res.interlinearGloss).toBe('want I [SUBJ] the ball red');
  });

  it('places adverbs immediately after the verb and applies hyphenated tso-/tsola- degree prefixes', () => {
    const comp = translateSentence('I quickly see the more cold moon', { mood: 'auto' }, store);
    expect(comp.layer3.tokens.map(t => t.slot)).toEqual([
      'verb',
      'adverb',
      'subject',
      'object.art',
      'object.noun',
      'object.adj'
    ]);
    const compAdj = comp.layer4.tokens.find(t => t.slot === 'object.adj');
    expect(compAdj?.degreePrefix).toBe('tso-');
    expect(compAdj?.phonemic).toBe(`tso-${generateForm('cold', undefined, store)}`);

    const sup = translateSentence('You help the most special friend', { mood: 'auto' }, store);
    const supAdj = sup.layer4.tokens.find(t => t.slot === 'object.adj');
    expect(supAdj?.degreePrefix).toBe('tsola-');
    expect(supAdj?.phonemic).toBe(`tsola-${generateForm('special', undefined, store)}`);
    expect(sup.layer5.spans.length).toBeGreaterThan(0);
  });

  it('handles English copular be clauses using Gan mood copulas (∅ / eb / at)', () => {
    const decl = translateSentence('The ball is red', { mood: 'auto' }, store);
    expect(decl.mood).toBe('declarative');
    expect(decl.surface).toBe('Se kerr rab');
    expect(decl.metrics.cypherPct).toBe(0);

    const intr = translateSentence('Is the ball red?', { mood: 'auto' }, store);
    expect(intr.mood).toBe('interrogative');
    expect(intr.surface).toBe('Se kerr eb rab?');
    expect(intr.interlinearGloss).toBe('the ball [INT] red');

    const subj = translateSentence('The ball is red', { mood: 'subjunctive' }, store);
    expect(subj.surface).toBe('Se kerr at rab');
  });
});
