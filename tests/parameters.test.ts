import { describe, expect, it } from 'vitest';
import { resolveNounPhraseOrder } from '../src/core/grammar.js';
import { analyseParameters } from '../src/core/parameters.js';
import { GrammarSpecSchema, type GrammarSpec } from '../src/core/types.js';

const make = (extra: Record<string, unknown> = {}): GrammarSpec =>
  GrammarSpecSchema.parse({ wordOrder: ['verb', 'subject', 'object'], affixSlots: [], agreementRules: [], ...extra }) as GrammarSpec;

const status = (spec: GrammarSpec, id: string) => analyseParameters(spec).findings.find(f => f.id === id)?.status;

describe('parameters and universals', () => {
  it('reads the settings as parameter values', () => {
    const report = analyseParameters(make());
    const value = (id: string) => report.parameters.find(p => p.id === id)?.value;
    expect(report.basicOrder).toBe('VSO');
    expect(value('null_subject')).toBe('Off');
    expect(value('wh')).toBe('Overt');
    expect(value('copula')).toBe('Zero');
    // Verb-object and preposition-noun are head-initial; possessor-noun is head-final by default.
    expect(value('head')).toBe('Mixed');
    expect(report.parameters.every(p => p.operation.length > 0)).toBe(true);
  });

  it('checks VSO against Greenberg 3, 12 and 17', () => {
    const ok = make();
    expect(status(ok, 'g3')).toBe('holds');
    expect(status(ok, 'g12')).toBe('holds');
    expect(status(ok, 'g17')).toBe('holds');

    const odd = make({
      syntax: { adpositionPosition: 'after_np', whPosition: 'in_situ', nounPhraseOrder: ['article', 'adjective', 'noun'] }
    });
    expect(status(odd, 'g3')).toBe('unusual');
    expect(status(odd, 'g12')).toBe('unusual');
    expect(status(odd, 'g17')).toBe('unusual');
  });

  it('offers fixes that make the finding hold', () => {
    let spec = make({ syntax: { adpositionPosition: 'after_np', nounPhraseOrder: ['numeral', 'demonstrative', 'adjective', 'noun', 'possessor', 'article'] } });
    for (const id of ['g3', 'g2', 'g20', 'g17']) {
      const finding = analyseParameters(spec).findings.find(f => f.id === id)!;
      if (finding.status === 'unusual') {
        expect(finding.fix).toBeDefined();
        spec = finding.fix!.apply(spec);
      }
      expect(status(spec, id)).toBe('holds');
    }
    const order = resolveNounPhraseOrder(spec);
    expect(order.indexOf('possessor')).toBeGreaterThan(order.indexOf('noun'));
    expect(spec.modifiers?.adjectivePosition).toBe('after_noun');
    expect(analyseParameters(spec).parameters.find(p => p.id === 'head')?.value).toBe('Head-initial');
  });

  it('accepts mirror-image order after the noun and rejects scrambled order before it', () => {
    expect(status(make({ syntax: { nounPhraseOrder: ['noun', 'adjective', 'numeral', 'demonstrative'] } }), 'g20')).toBe('holds');
    expect(status(make({ syntax: { nounPhraseOrder: ['noun', 'demonstrative', 'numeral', 'adjective'] } }), 'g20')).toBe('holds');
    expect(status(make({ syntax: { nounPhraseOrder: ['adjective', 'demonstrative', 'numeral', 'noun'] } }), 'g20')).toBe('unusual');
  });

  it('makes no prediction where a universal does not apply', () => {
    const svo = make({ wordOrder: ['subject', 'verb', 'object'] });
    expect(analyseParameters(svo).findings.some(f => f.id === 'g3')).toBe(false);
    expect(status(svo, 'g18')).toBe('not_applicable');
    expect(status(svo, 'g27')).toBe('not_applicable');
    expect(status(svo, 'null_subject')).toBe('not_applicable');
    expect(status(make({ wordOrder: ['object', 'verb', 'subject'] }), 'g1')).toBe('unusual');
  });

  it('applies the affix universal only to exclusively prefixing or suffixing languages', () => {
    const rule = (realization: string, value: string) => ({ category: 'tense', value, appliesTo: ['verb'], realization, form: 'x' });
    const suffixing = make({ morphology: { rules: [rule('suffix', 'past'), rule('suffix', 'future')] } });
    expect(status(suffixing, 'g27')).toBe('unusual');
    const mixed = make({ morphology: { rules: [rule('suffix', 'past'), rule('prefix', 'future')] } });
    expect(status(mixed, 'g27')).toBe('not_applicable');
  });
});
