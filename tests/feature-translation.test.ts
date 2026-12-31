import { beforeEach, describe, expect, it } from 'vitest';
import { getGrammarSpec, saveGrammarSpec } from '../src/core/grammar.js';
import { realizeWord } from '../src/core/morphology.js';
import { resolvePhonology } from '../src/core/phonology.js';
import { seedStore } from '../src/core/seeds.js';
import { createStore, type ConlangStore } from '../src/core/store.js';
import { GrammarSpecSchema, MorphologySchema, type GrammarSpec } from '../src/core/types.js';
import { checkCorpus } from '../src/engine/corpus-check.js';
import { translateSentence } from '../src/engine/translator.js';

function configure(store: ConlangStore, extra: Record<string, unknown>): void {
  const base = getGrammarSpec(store);
  saveGrammarSpec(GrammarSpecSchema.parse({ ...base, ...extra }) as GrammarSpec, store);
}

const say = (text: string, store: ConlangStore) => translateSentence(text, { mood: 'auto' }, store);

describe('feature-based translation', () => {
  let store: ConlangStore;

  beforeEach(() => {
    store = createStore();
    seedStore({ store, reset: true });
  });

  it('leaves features unmarked, and reports them, until a rule exists', () => {
    configure(store, { morphology: { rules: [] } });
    const res = say('I will see the dogs', store);
    expect(res.phonemic).toBe('zaa a se pos');
    expect(res.unmarkedFeatures).toEqual(expect.arrayContaining(['tense=future on verb', 'number=plural on noun']));
  });

  it('keeps the legacy behaviour when feature analysis is off', () => {
    const spec = { ...getGrammarSpec(store) };
    delete (spec as Record<string, unknown>).morphology;
    saveGrammarSpec(spec, store);
    const res = say('We will go', store);
    expect(res.interlinearGloss).toBe('will go we');
    expect(res.unmarkedFeatures).toEqual([]);
  });

  it('expresses tense, number and negation through rules of different kinds', () => {
    configure(store, {
      morphology: {
        rules: [
          { category: 'tense', value: 'past', appliesTo: ['verb'], realization: 'particle_before', form: 'ba' },
          { category: 'tense', value: 'future', appliesTo: ['verb'], realization: 'suffix', form: 'ti' },
          { category: 'number', value: 'plural', appliesTo: ['noun'], realization: 'prefix', form: 'aa' },
          { category: 'polarity', value: 'negative', appliesTo: ['verb', 'copula'], realization: 'particle_clause_initial', form: 'nu' }
        ]
      }
    });
    expect(say('I saw the dogs', store).phonemic).toBe('ba zaa a se aapos');
    expect(say('I saw the dogs', store).interlinearGloss).toBe('PST see I the PL-dog');
    expect(say('I will see the dog', store).phonemic).toBe('zaati a se pos');
    expect(say('I did not see the dog', store).phonemic).toBe('nu ba zaa a se pos');
    // Negation on an omitted copula still surfaces as a particle.
    expect(say('The ball is not red', store).phonemic).toBe('nu se kerr rab');
  });

  it('never silently drops negation when no rule covers it', () => {
    configure(store, { morphology: { rules: [] } });
    const res = say('I do not see the dog', store);
    expect(res.interlinearGloss).toContain('not');
  });

  it('lets an exact lexicon entry for an inflected word win over the rules', () => {
    configure(store, {
      morphology: { rules: [{ category: 'tense', value: 'past', appliesTo: ['verb'], realization: 'suffix', form: 'ti' }] }
    });
    // "wanted" has its own hand-entered entry in the seed lexicon.
    expect(say('I wanted the ball', store).phonemic).toBe('ba mot a se kerr');
    expect(say('I helped the friend', store).phonemic).toBe('yardti a se ylyeu');
  });

  it('applies allomorphs by stem shape and irregular forms by English word', () => {
    configure(store, {
      phonology: {
        phonemes: [
          ...['a', 'e', 'i', 'o', 'u'].map(symbol => ({ symbol, kind: 'vowel' })),
          ...['z', 'p', 's', 'r', 'k', 'd', 'y'].map(symbol => ({ symbol }))
        ]
      },
      morphology: {
        rules: [
          { category: 'number', value: 'plural', appliesTo: ['noun'], realization: 'suffix', form: 'i' },
          { category: 'number', value: 'plural', appliesTo: ['noun'], realization: 'suffix', form: 'ri', condition: '{V}$' },
          { category: 'number', value: 'plural', appliesTo: ['noun'], realization: 'replace', form: 'poz', lemmas: ['dog'] }
        ]
      }
    });
    const grammar = getGrammarSpec(store);
    const ph = resolvePhonology(grammar.phonology);
    const plural = [{ category: 'number', value: 'plural', source: 'inflection' as const }];
    const morph = MorphologySchema.parse(grammar.morphology);
    expect(realizeWord({ stem: 'kerr', pos: 'noun', lemma: 'ball', features: plural }, morph, ph).word).toBe('kerri');
    expect(realizeWord({ stem: 'kera', pos: 'noun', lemma: 'star', features: plural }, morph, ph).word).toBe('kerari');
    expect(realizeWord({ stem: 'pos', pos: 'noun', lemma: 'dog', features: plural }, morph, ph).word).toBe('poz');
  });

  it('runs sound rules at the join between stem and affix', () => {
    configure(store, {
      phonology: {
        phonemes: [{ symbol: 'a', kind: 'vowel' }, { symbol: 'e', kind: 'vowel' }, { symbol: 'b' }, { symbol: 'f' }],
        rules: [{ name: 'w-glide', target: '', replacement: 'w', left: 'a+', right: '{V}' }]
      },
      morphology: {
        rules: [{ category: 'tense', value: 'past', appliesTo: ['verb'], realization: 'prefix', form: 'ba' }]
      }
    });
    // give = "ef" in the seed lexicon; "gave" has no entry of its own.
    const res = say('I gave the ball', store);
    expect(res.phonemic).toBe('bawef a se kerr');
    const verb = res.layer4.tokens[0];
    expect(verb.morphemes?.map(m => m.text)).toEqual(['ba', 'ef']);
    expect(verb.soundSteps?.[0].rule.name).toBe('w-glide');
  });

  it('orders noun phrases, possessors and question words from the syntax settings', () => {
    configure(store, {
      morphology: { rules: [] },
      syntax: {
        nounPhraseOrder: ['noun', 'adjective', 'numeral', 'possessor', 'demonstrative', 'article'],
        possessorLinker: 'o',
        whPosition: 'clause_final',
        adpositionPosition: 'after_np'
      }
    });
    expect(say("I see the man's red ball", store).interlinearGloss).toBe('see I ball red [LINK] man the');
    expect(say('What do you want?', store).interlinearGloss).toBe('want you [INT] what');
    expect(say('I see the moon with the dog', store).interlinearGloss).toBe('see I moon the dog the with');
  });

  it('separates recipient and thing given, and honours a dedicated slot', () => {
    configure(store, { morphology: { rules: [] }, wordOrder: ['verb', 'subject', 'object', 'indirect'] });
    expect(say('You give me the ball', store).interlinearGloss).toBe('give you the ball me');
  });

  it('uses the pronoun table by role, and agreement rules inside the noun phrase', () => {
    configure(store, {
      morphology: {
        rules: [
          { category: 'number', value: 'plural', appliesTo: ['noun'], realization: 'suffix', form: 'i' },
          { category: 'number', value: 'plural', appliesTo: ['adjective'], realization: 'suffix', form: 'o' },
          { category: 'agreement', value: '1sg', appliesTo: ['verb'], realization: 'suffix', form: 'm' }
        ]
      },
      agreementRules: [{ feature: 'number', targets: ['adjective'] }],
      pronouns: [
        { person: '2', number: 'sg', case: 'subject', form: 'tu' },
        { person: '2', number: 'sg', case: 'object', form: 'te' }
      ]
    });
    expect(say('You help me', store).phonemic).toBe('yard tu ã');
    expect(say('I help you', store).phonemic).toBe('yardm a te');
    expect(say('I see the red balls', store).phonemic).toBe('zaam a se kerri rabo');
  });

  it('checks the corpus against the current rules', () => {
    const report = checkCorpus(store);
    expect(report.checked).toBeGreaterThan(0);
    expect(report.rows.filter(r => !r.pass)).toEqual([]);
  });
});
