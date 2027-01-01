import { describe, expect, it } from 'vitest';
import {
  analyseInventoryCoverage,
  applyPhraseRules,
  applyWordRules,
  checkPhonotactics,
  expandShape,
  resolvePhonology,
  segmentWord,
  syllabify,
  testPattern,
  toIpa
} from '../src/core/phonology.js';
import { PhonologySchema } from '../src/core/types.js';

const spec = PhonologySchema.parse({
  phonemes: [
    { symbol: 'a', kind: 'vowel' },
    { symbol: 'e', kind: 'vowel' },
    { symbol: 'u', kind: 'vowel' },
    { symbol: 'ã', kind: 'vowel', ipa: 'ã' },
    { symbol: 'b' },
    { symbol: 'f' },
    { symbol: 'k' },
    { symbol: 'n', ipa: 'n' },
    { symbol: 'm' },
    { symbol: 'r' },
    { symbol: 's' },
    { symbol: 't' },
    { symbol: 'ts', ipa: 't͡s' },
    { symbol: "y'", ipa: 'ʲ' }
  ],
  classes: [{ name: 'N', members: ['n', 'm'] }],
  syllableShapes: ['(C)V(C)'],
  forbidden: [{ pattern: '{N}{N}', message: 'no double nasals' }],
  stress: 'penultimate',
  rules: [
    { name: 'w-glide', target: '', replacement: 'w', left: 'a+', right: '{V}' },
    { name: 'final devoicing', target: 'b', replacement: 'p', right: '#' },
    { name: 'elision', target: 'a#', replacement: '', right: 'a', scope: 'phrase' }
  ]
});
const ph = resolvePhonology(spec);

describe('phonology', () => {
  it('segments multi-character phonemes greedily and reports unknown characters', () => {
    expect(segmentWord('tsaky\'a', ph).map(s => s.text)).toEqual(['ts', 'a', 'k', "y'", 'a']);
    const issues = checkPhonotactics('tsaqa', ph);
    expect(issues).toHaveLength(1);
    expect(issues[0].kind).toBe('unknown_segment');
  });

  it('expands optional syllable shapes and syllabifies with maximal onsets', () => {
    expect(expandShape('(C)V(C)').map(s => s.join('')).sort()).toEqual(['CV', 'CVC', 'V', 'VC']);
    const syllables = syllabify(segmentWord('tsakama', ph), ph)!;
    expect(syllables.map(s => s.map(x => x.text).join(''))).toEqual(['tsa', 'ka', 'ma']);
    expect(checkPhonotactics('tsakk', ph).map(i => i.kind)).toEqual(['syllable_shape']);
  });

  it('flags forbidden sequences using classes', () => {
    expect(checkPhonotactics('anma', ph).some(i => i.kind === 'forbidden_sequence')).toBe(true);
    expect(checkPhonotactics('ana', ph)).toEqual([]);
  });

  it('applies boundary rules first, then word rules, and traces each step', () => {
    const joined = applyWordRules(['ba', 'ef'], ph);
    expect(joined.output).toBe('bawef');
    expect(joined.steps.map(s => s.rule.name)).toEqual(['w-glide']);
    // No boundary, so the glide rule does not fire inside a stem.
    expect(applyWordRules(['bae'], ph).output).toBe('bae');
    expect(applyWordRules(['ka', 'b'], ph).output).toBe('kap');
  });

  it('applies phrase rules across word boundaries; deleting the boundary joins the words', () => {
    expect(applyPhraseRules(['ba', 'ata', 'ka'], ph).output).toBe('bata ka');
  });

  it('transcribes to IPA with stress', () => {
    expect(toIpa('tsana', ph)).toBe('ˈt͡sa.na');
    expect(toIpa('tsana ka?', ph)).toBe('ˈt͡sa.na ka?');
  });

  it('reports inventory coverage', () => {
    const cov = analyseInventoryCoverage(['tsaq', 'aqa'], ph);
    expect(cov.unknownSegments[0]).toMatchObject({ segment: 'q', count: 2 });
    expect(cov.unusedPhonemes).toContain('e');
  });

  it('reports rule errors instead of throwing', () => {
    const broken = resolvePhonology(PhonologySchema.parse({
      phonemes: [{ symbol: 'a', kind: 'vowel' }],
      rules: [{ name: 'bad', target: '{Nope}', replacement: 'x' }]
    }));
    const res = applyWordRules(['a'], broken);
    expect(res.output).toBe('a');
    expect(res.errors[0]).toContain('Unknown phoneme class');
  });

  it('ignores rows that are still empty instead of hanging on them', () => {
    // "Add sound" puts a row with no symbol into the live grammar before anything is typed.
    const draft = resolvePhonology({
      phonemes: [{ symbol: '', ipa: null, kind: 'consonant', notes: null }, { symbol: 'k', ipa: null, kind: 'consonant', notes: null }],
      classes: [{ name: 'N', members: ['', 'k'] }],
      syllableShapes: [],
      forbidden: [{ pattern: '', message: null }],
      rules: [{ name: '', target: null, replacement: 'x', left: null, right: null, scope: 'word', enabled: true, notes: null }],
      stress: 'none'
    } as unknown as Parameters<typeof resolvePhonology>[0]);
    expect(segmentWord('kerr', draft).map(s => s.text)).toEqual(['k', 'e', 'r', 'r']);
    const cov = analyseInventoryCoverage(['kerr'], draft);
    expect(cov.unknownSegments.map(u => u.segment)).toEqual(['r', 'e']);
    expect(cov.unusedPhonemes).toEqual([]);
    expect(checkPhonotactics('kerr', draft).filter(i => i.kind === 'forbidden_sequence' || i.kind === 'invalid_pattern')).toEqual([]);
    expect(applyWordRules(['kerr'], draft)).toMatchObject({ output: 'kerr', errors: [] });
    expect(testPattern('{N}', 'k', draft)).toBe(true);
  });
});
