import { beforeEach, describe, expect, it } from 'vitest';
import { getGrammarSpec, isFeatureAnalysisOn, saveGrammarSpec } from '../src/core/grammar.js';
import { realizeWord, testCondition } from '../src/core/morphology.js';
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

  const CLAUSE_RULES = [
    { category: 'polarity', value: 'negative', appliesTo: ['verb', 'copula'], realization: 'particle_clause_initial', form: 'nu' },
    { category: 'tense', value: 'past', appliesTo: ['verb', 'copula'], realization: 'particle_before', form: 'ba' }
  ];

  it('keeps tense and negation on "is/was" when the sentence also has a verb', () => {
    configure(store, { morphology: { rules: CLAUSE_RULES } });
    expect(say('I see the dog and the ball is not red', store).interlinearGloss).toBe('see I the dog and NEG the ball red');
    expect(say('She was not happy to see me', store).interlinearGloss).toBe('NEG she PST happy see me');
    expect(say('I think the ball is not red', store).interlinearGloss).toBe('think I NEG the ball red');
    expect(say('The ball is red and I see it', store).interlinearGloss).toBe('the ball red and see I it');
    // Sentences with one predicate are unchanged.
    expect(say('The ball is not red', store).phonemic).toBe('nu se kerr rab');
    expect(say('I did not see the dog', store).phonemic).toBe('nu ba zaa a se pos');
  });

  it('only leaves out personal pronouns when subjects may be dropped', () => {
    configure(store, { morphology: { rules: [] }, syntax: { dropSubjectPronouns: true } });
    expect(say('I see the dog', store).interlinearGloss).toBe('see the dog');
    expect(say('Who sees the dog?', store).interlinearGloss).toContain('who');
    expect(say('This is my friend', store).interlinearGloss).toBe('this my friend');
  });

  it('does not read a noun compound as recipient plus thing given', () => {
    configure(store, {
      morphology: { rules: [{ category: 'case', value: 'indirect', appliesTo: ['noun'], realization: 'suffix', form: 'DAT' }] }
    });
    expect(say('I see the apple tree', store).interlinearGloss).toBe('see I the apple tree');
    expect(say('I want ice cream', store).interlinearGloss).toBe('want I ice cream');
    expect(say('Give the man the ball', store).interlinearGloss).toBe('give the man-DAT the ball');
    expect(say('Give me the ball', store).layer3.activeRules).toContain('Two objects: recipient + thing given');
  });

  it('picks reflexive, possessive and recipient forms from the pronoun table', () => {
    configure(store, {
      morphology: { rules: [] },
      pronouns: [
        { person: '1', number: 'sg', case: 'subject', form: 'na' },
        { person: '1', number: 'sg', case: 'object', form: 'ne' },
        { person: '1', number: 'sg', case: 'reflexive', form: 'nez' },
        { person: '1', number: 'sg', case: 'possessor', form: 'nem' }
      ]
    });
    expect(say('I see myself', store).phonemic).toBe('zaa na nez');
    expect(say('Give me the ball', store).phonemic).toBe('ef ne se kerr');
    expect(say('The dog is with me', store).phonemic).toBe('se pos go ne');
    expect(say('I see my dog', store).phonemic).toBe('zaa na nem pos');
  });

  it('applies a possessor rule for pronouns to "my" and a noun rule to "the man\'s"', () => {
    configure(store, {
      morphology: { rules: [{ category: 'case', value: 'possessor', appliesTo: ['pronoun', 'noun'], realization: 'suffix', form: 'GEN' }] }
    });
    const mine = say('I see my dog', store);
    expect(mine.interlinearGloss).toBe('see I my-GEN dog');
    expect(mine.unmarkedFeatures).toEqual([]);
    expect(say("I see the man's dog", store).interlinearGloss).toBe('see I the man-GEN dog');
  });

  it('accepts "#" as the word edge in a rule condition', () => {
    configure(store, {
      phonology: { phonemes: [{ symbol: 'p', kind: 'consonant' }, { symbol: 's', kind: 'consonant' }, { symbol: 'o', kind: 'vowel' }] },
      morphology: {
        rules: [
          { category: 'number', value: 'plural', appliesTo: ['noun'], realization: 'suffix', form: 'ta', condition: '{C}#', priority: 1 },
          { category: 'number', value: 'plural', appliesTo: ['noun'], realization: 'suffix', form: 'ka' }
        ]
      }
    });
    expect(say('I see the dogs', store).phonemic).toBe('zaa a se posta');
    const ph = resolvePhonology(getGrammarSpec(store).phonology);
    expect(testCondition('#{C}', 'pos', ph)).toBe(true);
    expect(testCondition('{V}$', 'pos', ph)).toBe(false);
    expect(testCondition('[^o]$', 'pos', ph)).toBe(true);
  });

  it('pauses feature analysis without losing the rules', () => {
    configure(store, {
      morphology: { enabled: false, rules: [{ category: 'tense', value: 'future', appliesTo: ['verb'], realization: 'suffix', form: 'ti' }] }
    });
    expect(isFeatureAnalysisOn(getGrammarSpec(store))).toBe(false);
    expect(say('We will go', store).interlinearGloss).toBe('will go we');
    expect(getGrammarSpec(store).morphology?.rules).toHaveLength(1);

    const { enabled: _enabled, ...rest } = getGrammarSpec(store).morphology!;
    configure(store, { morphology: rest });
    expect(isFeatureAnalysisOn(getGrammarSpec(store))).toBe(true);
    expect(say('I will see the dog', store).phonemic).toBe('zaati a se pos');
  });
});
