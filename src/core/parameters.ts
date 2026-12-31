/**
 * Reads the grammar settings as a set of parameter values in the Principles and
 * Parameters sense, and checks them against well-known cross-linguistic universals.
 *
 * Nothing here blocks a choice. A constructed language may break any of these;
 * the point is to show where a design sits relative to attested human languages.
 */
import { resolveNounPhraseOrder } from './grammar.js';
import { SyntaxSchema, type GrammarSpec, type NpSlot } from './types.js';

export type ParameterSetting = {
  id: string;
  name: string;
  value: string;
  detail: string;
  /** The step of the translation algorithm this setting controls. */
  operation: string;
};

export type FindingStatus = 'holds' | 'unusual' | 'note' | 'not_applicable';

export type Finding = {
  id: string;
  /** Where the generalisation comes from. */
  source: string;
  /** The generalisation, paraphrased. */
  claim: string;
  /** 'absolute' = stated without exceptions by its author; 'tendency' = statistical. */
  strength: 'absolute' | 'tendency' | 'principle';
  status: FindingStatus;
  detail: string;
  fix?: { label: string; apply: (spec: GrammarSpec) => GrammarSpec };
};

export type HeadDirection = 'initial' | 'final';

export type ParameterReport = {
  basicOrder: string;
  heads: { phrase: string; example: string; direction: HeadDirection }[];
  parameters: ParameterSetting[];
  findings: Finding[];
};

/** Share of languages with each dominant order, from WALS feature 81A (Dryer 2013), 1,377 languages. */
const ORDER_FREQUENCY: Record<string, string> = {
  SOV: 'the most common order, about 41% of languages (Japanese, Turkish, Hindi)',
  SVO: 'the second most common order, about 35% of languages (English, Mandarin, Swahili)',
  VSO: 'about 7% of languages (Irish, Welsh, Classical Arabic, Tagalog)',
  VOS: 'about 2% of languages (Malagasy, Fijian)',
  OVS: 'under 1% of languages (Hixkaryana)',
  OSV: 'the rarest order, a handful of languages (Nadëb)'
};

/** Set the noun-phrase order, keeping the two older position settings in step. */
export function withNounPhraseOrder(spec: GrammarSpec, order: NpSlot[]): GrammarSpec {
  const syntax = spec.syntax ?? SyntaxSchema.parse({});
  const modifiers = spec.modifiers ?? { adverbPosition: 'after_verb' as const, adjectivePosition: 'after_noun' as const };
  const articles = spec.articles ?? { definite: 'se', indefinite: null, position: 'before_noun' as const };
  return {
    ...spec,
    syntax: { ...syntax, nounPhraseOrder: order },
    modifiers: { ...modifiers, adjectivePosition: order.indexOf('adjective') > order.indexOf('noun') ? 'after_noun' : 'before_noun' },
    articles: { ...articles, position: order.indexOf('article') > order.indexOf('noun') ? 'after_noun' : 'before_noun' }
  };
}

function withSyntax(spec: GrammarSpec, changes: Partial<NonNullable<GrammarSpec['syntax']>>): GrammarSpec {
  return { ...spec, syntax: { ...(spec.syntax ?? SyntaxSchema.parse({})), ...changes } };
}

function moveSlot(order: NpSlot[], slot: NpSlot, side: 'before' | 'after'): NpSlot[] {
  const rest = order.filter(s => s !== slot);
  const nounAt = rest.indexOf('noun');
  rest.splice(side === 'before' ? nounAt : nounAt + 1, 0, slot);
  return rest;
}

const SLOT_NAME: Record<string, string> = { demonstrative: 'demonstrative', numeral: 'numeral', adjective: 'adjective' };

export function analyseParameters(spec: GrammarSpec): ParameterReport {
  const syntax = spec.syntax ?? SyntaxSchema.parse({});
  const np = resolveNounPhraseOrder(spec);
  const at = (slot: NpSlot) => np.indexOf(slot);
  const before = (slot: NpSlot) => at(slot) < at('noun');

  const core = spec.wordOrder.filter(c => c === 'verb' || c === 'subject' || c === 'object');
  const basicOrder = core.map(c => c[0].toUpperCase()).join('');
  const pos = (c: string) => core.indexOf(c as (typeof core)[number]);
  const complete = core.length === 3;
  const verbBeforeObject = pos('verb') < pos('object');
  const subjectBeforeObject = pos('subject') < pos('object');
  const verbInitial = complete && pos('verb') === 0;
  const prepositions = syntax.adpositionPosition === 'before_np';
  const possessorBeforeNoun = before('possessor');
  const adjectiveBeforeNoun = before('adjective');

  const rules = (spec.morphology?.rules ?? []).filter(r => r.enabled !== false);
  const prefixing = rules.filter(r => r.realization === 'prefix').length;
  const suffixing = rules.filter(r => r.realization === 'suffix').length;
  const particles = rules.filter(r => r.realization.startsWith('particle')).length;
  const otherBound = rules.filter(r => ['circumfix', 'reduplication', 'replace'].includes(r.realization)).length;
  const verbAgreement = rules.some(r => r.category === 'agreement' && r.realization !== 'none');

  /* ---------- parameters ---------- */

  const heads: ParameterReport['heads'] = [];
  if (complete) heads.push({ phrase: 'Verb phrase', example: verbBeforeObject ? 'verb, then object' : 'object, then verb', direction: verbBeforeObject ? 'initial' : 'final' });
  heads.push({ phrase: 'Adposition phrase', example: prepositions ? 'preposition, then noun phrase' : 'noun phrase, then postposition', direction: prepositions ? 'initial' : 'final' });
  heads.push({ phrase: 'Possessed noun phrase', example: possessorBeforeNoun ? 'possessor, then noun' : 'noun, then possessor', direction: possessorBeforeNoun ? 'final' : 'initial' });
  const directions = new Set(heads.map(h => h.direction));
  const headValue = directions.size > 1 ? 'Mixed' : directions.has('initial') ? 'Head-initial' : 'Head-final';

  const parameters: ParameterSetting[] = [];
  if (complete) {
    parameters.push({
      id: 'order',
      name: 'Basic order',
      value: basicOrder,
      detail: `${basicOrder} is ${ORDER_FREQUENCY[basicOrder] ?? 'an unclassified order'}.`
        + (verbInitial ? ' Verb-first orders are usually analysed as an underlying subject-verb-object clause whose verb has moved to the front.' : ''),
      operation: 'Reordering: after English is parsed into verb, subject and object phrases, the phrases are laid out again in this order.'
    });
  }
  parameters.push({
    id: 'head',
    name: 'Head direction',
    value: headValue,
    detail: directions.size > 1
      ? 'Phrases do not all put their head on the same side. Many natural languages are mixed in this way (German, Mandarin, Persian), but consistent languages are more common.'
      : `Every phrase type puts its head ${directions.has('initial') ? 'first, before its complement' : 'last, after its complement'}.`,
    operation: 'Linearisation: inside each phrase, the head and its dependents are placed on the chosen sides (adposition and noun phrase, noun and possessor).'
  });
  parameters.push({
    id: 'null_subject',
    name: 'Null subject',
    value: syntax.dropSubjectPronouns ? 'On' : 'Off',
    detail: syntax.dropSubjectPronouns
      ? 'Subject pronouns are left out (Italian, Spanish, Japanese).'
      : 'Subject pronouns are always pronounced (English, French).',
    operation: 'Deletion: a subject pronoun is removed from the clause. Any agreement it triggers on the verb is computed first.'
  });
  parameters.push({
    id: 'wh',
    name: 'Question-word movement',
    value: syntax.whPosition === 'fronted' ? 'Overt' : syntax.whPosition === 'in_situ' ? 'In situ' : 'Rightward',
    detail: syntax.whPosition === 'fronted'
      ? 'Question words move to the front of the clause (English, Irish).'
      : syntax.whPosition === 'in_situ'
        ? 'Question words stay where the answer would be (Mandarin, Japanese).'
        : 'Question words go to the end of the clause. This is very rare in spoken languages; it is reported for some sign languages.',
    operation: 'Movement: the question phrase is lifted out of its role position and placed at the chosen edge of the clause, or left where it is.'
  });
  parameters.push({
    id: 'copula',
    name: 'Copula in statements',
    value: spec.moodCopulas?.declarative ? 'Overt' : 'Zero',
    detail: spec.moodCopulas?.declarative
      ? `“The ball is red” uses the word “${spec.moodCopulas.declarative}”.`
      : '“The ball is red” has no word for “is” (as in Russian, Arabic and Hebrew in the present tense).',
    operation: 'Deletion with stranding: “is” is removed, but its tense, negation and mood stay behind and are spelled out by any particle rules.'
  });
  if (rules.length > 0) {
    const bound = prefixing + suffixing + otherBound;
    parameters.push({
      id: 'morphology',
      name: 'Morphological type',
      value: bound === 0 ? 'Analytic' : particles === 0 ? 'Synthetic' : particles > bound ? 'Mostly analytic' : 'Mostly synthetic',
      detail: `${particles} grammatical ${particles === 1 ? 'meaning is' : 'meanings are'} expressed by separate words, ${prefixing} by prefixes, ${suffixing} by suffixes${otherBound ? `, ${otherBound} by other changes to the word` : ''}.`,
      operation: 'Spell-out: each grammatical feature read off the English is realised by its rule as an affix or a separate word, then sound rules apply at the joins.'
    });
  }

  /* ---------- universals ---------- */

  const findings: Finding[] = [];

  findings.push({
    id: 'structure',
    source: 'Chomsky, structure dependence',
    claim: 'Grammatical rules refer to phrases and their heads, never to positions counted along the string of words.',
    strength: 'principle',
    status: 'holds',
    detail: 'Built in: every setting here is stated over subjects, objects, noun phrases and their heads, so no rule of the form “the third word” can be written.'
  });

  if (complete) {
    findings.push({
      id: 'g1',
      source: 'Greenberg 1963, Universal 1',
      claim: 'With a noun subject and a noun object, the dominant order almost always has the subject before the object.',
      strength: 'tendency',
      status: subjectBeforeObject ? 'holds' : 'unusual',
      detail: subjectBeforeObject
        ? `${basicOrder} puts the subject first.`
        : `${basicOrder} puts the object first. Object-before-subject orders together make up roughly 3% of languages.`
    });

    if (basicOrder === 'VSO') {
      findings.push({
        id: 'g3',
        source: 'Greenberg 1963, Universal 3',
        claim: 'Languages with dominant VSO order have prepositions.',
        strength: 'absolute',
        status: prepositions ? 'holds' : 'unusual',
        detail: prepositions ? 'VSO with prepositions.' : 'VSO with postpositions. Greenberg found no such language; later surveys found very few.',
        fix: prepositions ? undefined : { label: 'Use prepositions', apply: s => withSyntax(s, { adpositionPosition: 'before_np' }) }
      });
      findings.push({
        id: 'g12',
        source: 'Greenberg 1963, Universal 12',
        claim: 'A VSO language puts question words first in question-word questions.',
        strength: 'absolute',
        status: syntax.whPosition === 'fronted' ? 'holds' : 'unusual',
        detail: syntax.whPosition === 'fronted' ? 'Question words are fronted.' : 'Question words are not fronted.',
        fix: syntax.whPosition === 'fronted' ? undefined : { label: 'Front question words', apply: s => withSyntax(s, { whPosition: 'fronted' }) }
      });
      findings.push({
        id: 'g17',
        source: 'Greenberg 1963, Universal 17',
        claim: 'VSO languages overwhelmingly put the adjective after the noun.',
        strength: 'tendency',
        status: adjectiveBeforeNoun ? 'unusual' : 'holds',
        detail: adjectiveBeforeNoun ? 'The adjective comes before the noun.' : 'The adjective follows the noun.',
        fix: adjectiveBeforeNoun ? { label: 'Put adjectives after the noun', apply: s => withNounPhraseOrder(s, moveSlot(resolveNounPhraseOrder(s), 'adjective', 'after')) } : undefined
      });
    }

    if (basicOrder === 'SOV') {
      findings.push({
        id: 'g4',
        source: 'Greenberg 1963, Universal 4',
        claim: 'SOV languages overwhelmingly have postpositions.',
        strength: 'tendency',
        status: prepositions ? 'unusual' : 'holds',
        detail: prepositions ? 'SOV with prepositions (attested, for example Persian, but uncommon).' : 'SOV with postpositions.',
        fix: prepositions ? { label: 'Use postpositions', apply: s => withSyntax(s, { adpositionPosition: 'after_np' }) } : undefined
      });
    }
  }

  {
    const expectedBefore = !prepositions;
    const ok = possessorBeforeNoun === expectedBefore;
    findings.push({
      id: 'g2',
      source: 'Greenberg 1963, Universal 2',
      claim: 'With prepositions, the possessor almost always follows the noun it possesses; with postpositions, it almost always precedes.',
      strength: 'tendency',
      status: ok ? 'holds' : 'unusual',
      detail: `${prepositions ? 'Prepositions' : 'Postpositions'}, and the possessor comes ${possessorBeforeNoun ? 'before' : 'after'} the noun.`
        + (ok ? '' : ' English is a well-known partial exception (“the man’s dog” beside “the dog of the man”). The universal is about noun possessors; this setting also places “my” and “your”.'),
      fix: ok ? undefined : {
        label: `Put the possessor ${expectedBefore ? 'before' : 'after'} the noun`,
        apply: s => withNounPhraseOrder(s, moveSlot(resolveNounPhraseOrder(s), 'possessor', expectedBefore ? 'before' : 'after'))
      }
    });
  }

  {
    const applicable = adjectiveBeforeNoun;
    const ok = before('demonstrative') && before('numeral');
    findings.push({
      id: 'g18',
      source: 'Greenberg 1963, Universal 18',
      claim: 'When the adjective comes before the noun, the demonstrative and the numeral overwhelmingly do too.',
      strength: 'tendency',
      status: !applicable ? 'not_applicable' : ok ? 'holds' : 'unusual',
      detail: !applicable
        ? 'The adjective follows the noun, so this makes no prediction.'
        : ok ? 'Demonstrative and numeral also come before the noun.' : 'The adjective comes before the noun but the demonstrative or numeral follows it.'
    });
  }

  {
    const trio: NpSlot[] = ['demonstrative', 'numeral', 'adjective'];
    const pre = trio.filter(before).sort((a, b) => at(a) - at(b));
    const post = trio.filter(s => !before(s)).sort((a, b) => at(a) - at(b));
    const canonical = (list: NpSlot[]) => [...list].sort((a, b) => trio.indexOf(a) - trio.indexOf(b));
    const same = (a: NpSlot[], b: NpSlot[]) => a.join() === b.join();
    const preOk = same(pre, canonical(pre));
    const postOk = same(post, canonical(post)) || same(post, canonical(post).reverse());
    const describe = [...pre.map(s => SLOT_NAME[s]), 'noun', ...post.map(s => SLOT_NAME[s])].join(', ');
    findings.push({
      id: 'g20',
      source: 'Greenberg 1963, Universal 20',
      claim: 'Before the noun, demonstrative, numeral and adjective always come in that order. After the noun, they come in that order or its mirror image.',
      strength: 'absolute',
      status: preOk && postOk ? 'holds' : 'unusual',
      detail: `Current order: ${describe}.`
        + (preOk && postOk ? '' : ' Later work (Cinque 2005) found a few more attested orders after the noun, but none that break the order before it.'),
      fix: preOk && postOk ? undefined : {
        label: 'Reorder to an attested pattern',
        apply: s => {
          const order = resolveNounPhraseOrder(s);
          const isTrio = (slot: NpSlot) => trio.includes(slot);
          const nounAt = order.indexOf('noun');
          const preSorted = canonical(order.slice(0, nounAt).filter(isTrio));
          const postSorted = canonical(order.slice(nounAt + 1).filter(isTrio)).reverse();
          let pi = 0;
          let qi = 0;
          return withNounPhraseOrder(s, order.map((slot, i) => (!isTrio(slot) ? slot : i < nounAt ? preSorted[pi++] : postSorted[qi++])));
        }
      }
    });
  }

  {
    const bound = prefixing + suffixing;
    const onlySuffixes = bound >= 2 && prefixing === 0;
    const onlyPrefixes = bound >= 2 && suffixing === 0;
    const ok = onlySuffixes ? !prepositions : onlyPrefixes ? prepositions : true;
    findings.push({
      id: 'g27',
      source: 'Greenberg 1963, Universal 27',
      claim: 'An exclusively suffixing language has postpositions; an exclusively prefixing language has prepositions.',
      strength: 'absolute',
      status: !(onlySuffixes || onlyPrefixes) ? 'not_applicable' : ok ? 'holds' : 'unusual',
      detail: !(onlySuffixes || onlyPrefixes)
        ? (bound < 2 ? 'Too few affix rules so far to say.' : 'The language uses both prefixes and suffixes, so this makes no prediction.')
        : `All ${bound} affix rules so far are ${onlySuffixes ? 'suffixes' : 'prefixes'}, and the language has ${prepositions ? 'prepositions' : 'postpositions'}.`
    });
  }

  {
    const position = spec.moodCopulas?.position ?? 'after_subject';
    const hasParticle = Boolean(spec.moodCopulas?.interrogative);
    const edge = position !== 'after_subject';
    const ok = position === 'clause_initial' ? prepositions : !prepositions;
    findings.push({
      id: 'g9',
      source: 'Greenberg 1963, Universal 9',
      claim: 'A question particle placed at the edge of the sentence tends to be initial with prepositions and final with postpositions.',
      strength: 'tendency',
      status: !hasParticle || !edge ? 'not_applicable' : ok ? 'holds' : 'unusual',
      detail: !hasParticle
        ? 'There is no question word-marker.'
        : !edge
          ? 'The question marker sits inside the clause, after the subject, so this makes no prediction. A marker in a fixed clause-internal slot behaves more like an auxiliary than a particle.'
          : `The question marker is clause-${position === 'clause_initial' ? 'initial' : 'final'} and the language has ${prepositions ? 'prepositions' : 'postpositions'}.`
    });
  }

  findings.push({
    id: 'null_subject',
    source: 'Taraldsen 1978; Rizzi 1982; Huang 1984',
    claim: 'Languages that leave out subject pronouns either mark person on the verb richly enough to recover the subject, or have no agreement at all and recover it from the conversation.',
    strength: 'tendency',
    status: !syntax.dropSubjectPronouns ? 'not_applicable' : 'note',
    detail: !syntax.dropSubjectPronouns
      ? 'Subject pronouns are kept.'
      : verbAgreement
        ? 'Subject pronouns are dropped and the verb carries person agreement (the Italian or Spanish type). Check that the agreement rules tell the persons apart.'
        : 'Subject pronouns are dropped and there are no person-agreement rules (the Japanese or Mandarin type): the subject is understood from context.'
  });

  return { basicOrder, heads, parameters, findings };
}
