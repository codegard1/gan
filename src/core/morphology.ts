import { applyWordRules, testPattern, type ResolvedPhonology, type SoundRuleStep } from './phonology.js';
import { MorphologySchema, type MorphologySpec, type MorphRule } from './types.js';

/**
 * A grammatical feature detected on an English word.
 *   inflection: carried by the word's own English form (walked, dogs, walking)
 *   auxiliary:  carried by a stripped English helper word (did, will, not, has)
 *   syntax:     assigned from the word's position (subject, object, possessor)
 *   agreement:  copied from another word (subject → verb, noun → adjective)
 */
export type Feature = {
  category: string;
  value: string;
  source: 'inflection' | 'auxiliary' | 'syntax' | 'agreement';
};

export type Morpheme = {
  text: string;
  kind: 'prefix' | 'stem' | 'suffix';
  /** Interlinear label, e.g. PST. Empty for the stem. */
  label: string;
  ruleIndex: number | null;
};

export type ParticlePlacement = 'before' | 'after' | 'clause_initial' | 'clause_final';

export type MorphParticle = {
  form: string;
  placement: ParticlePlacement;
  label: string;
  slot: number;
  ruleIndex: number;
};

export type FeatureOutcome = {
  feature: Feature;
  /** rule: a rule fired. lexical: absorbed by an exact lexicon entry. unmarked: no rule, nothing emitted. */
  status: 'rule' | 'lexical' | 'unmarked' | 'no_host';
  ruleIndex: number | null;
  description: string;
};

export type WordRealization = {
  word: string;
  stem: string;
  morphemes: Morpheme[];
  particles: MorphParticle[];
  outcomes: FeatureOutcome[];
  soundSteps: SoundRuleStep[];
  errors: string[];
};

export const EMPTY_MORPHOLOGY: MorphologySpec = MorphologySchema.parse({});

export function featureLabel(feature: { category: string; value: string }): string {
  const short: Record<string, string> = {
    'tense:past': 'PST', 'tense:present': 'PRS', 'tense:future': 'FUT',
    'aspect:progressive': 'PROG', 'aspect:perfect': 'PRF',
    'polarity:negative': 'NEG', 'voice:passive': 'PASS',
    'mood:imperative': 'IMP', 'mood:interrogative': 'INT', 'mood:subjunctive': 'SBJV',
    'form:infinitive': 'INF', 'form:gerund': 'GER', 'form:past_participle': 'PTCP',
    'number:plural': 'PL', 'number:singular': 'SG',
    'case:subject': 'NOM', 'case:object': 'ACC', 'case:oblique': 'OBL', 'case:indirect': 'DAT', 'case:possessor': 'GEN',
    'definiteness:definite': 'DEF', 'definiteness:indefinite': 'INDF'
  };
  const key = `${feature.category}:${feature.value}`;
  if (short[key]) return short[key];
  if (feature.category === 'agreement') return feature.value.toUpperCase();
  return feature.value.toUpperCase();
}

function ruleLabel(rule: MorphRule): string {
  return rule.label.trim() || featureLabel(rule);
}

function splitPair(form: string): [string, string] {
  const match = /^(.*?)(?:…|\.\.\.|_)(.*)$/su.exec(form);
  if (!match) return [form, ''];
  return [match[1].trim(), match[2].trim()];
}

function specificity(rule: MorphRule): number {
  return (rule.lemmas.length > 0 ? 2 : 0) + (rule.condition ? 1 : 0);
}

function mentionsWordEdge(pattern: string): boolean {
  for (let i = 0; i < pattern.length; i++) {
    if (pattern[i] === '\\') { i += 1; continue; }
    if (pattern[i] === '#') return true;
  }
  return false;
}

/**
 * Test a stem condition. Conditions share the sound-rule notation, where "#" is the
 * edge of a word, so a condition that uses "#" is tested against "#stem#". One that
 * does not is tested against the bare stem, so "^" and "$" keep their usual meaning
 * (and a negated class such as [^aeiou]$ cannot match the edge marker by accident).
 */
export function testCondition(condition: string, stem: string, ph: ResolvedPhonology): boolean {
  return testPattern(condition, mentionsWordEdge(condition) ? `#${stem}#` : stem, ph);
}

/** Pick the single rule that realises a feature for this word, or null when the feature is unmarked. */
export function selectRule(
  feature: { category: string; value: string },
  host: { pos: string; lemma: string; stem: string },
  morphology: MorphologySpec,
  ph: ResolvedPhonology,
  errors: string[] = []
): { rule: MorphRule; ruleIndex: number } | null {
  const lemma = host.lemma.toLowerCase();
  const candidates = morphology.rules
    .map((rule, ruleIndex) => ({ rule, ruleIndex }))
    .filter(({ rule }) => {
      if (!rule.enabled) return false;
      if (rule.category !== feature.category || rule.value !== feature.value) return false;
      if (rule.appliesTo.length > 0 && !rule.appliesTo.includes(host.pos)) return false;
      if (rule.lemmas.length > 0 && !rule.lemmas.some(l => l.toLowerCase() === lemma)) return false;
      if (rule.condition) {
        try {
          if (!testCondition(rule.condition, host.stem, ph)) return false;
        } catch (error) {
          errors.push(`Morphology rule ${ruleLabel(rule)}: condition ${rule.condition}: ${(error as Error).message}`);
          return false;
        }
      }
      return true;
    })
    .sort((a, b) =>
      specificity(b.rule) - specificity(a.rule) ||
      a.rule.priority - b.rule.priority ||
      a.ruleIndex - b.ruleIndex
    );
  return candidates[0] ?? null;
}

/** True when any enabled rule could realise this feature on a word of the given part of speech. */
export function hasRuleFor(
  feature: { category: string; value: string },
  pos: string,
  morphology: MorphologySpec
): boolean {
  return morphology.rules.some(rule =>
    rule.enabled &&
    rule.category === feature.category &&
    rule.value === feature.value &&
    (rule.appliesTo.length === 0 || rule.appliesTo.includes(pos))
  );
}

/**
 * Build the surface form of one word from its stem and features.
 * `absorbed` lists features already expressed by an exact lexicon entry; they are reported but not re-applied.
 * `stem === null` means there is no word to attach to (for example an omitted copula):
 * particles are still produced, affixes are reported as having no host.
 */
export function realizeWord(
  input: {
    stem: string | null;
    pos: string;
    lemma: string;
    features: Feature[];
    absorbed?: Feature[];
    extraPrefixes?: Morpheme[];
    extraSuffixes?: Morpheme[];
  },
  morphology: MorphologySpec,
  ph: ResolvedPhonology
): WordRealization {
  const errors: string[] = [];
  const outcomes: FeatureOutcome[] = [];
  const particles: MorphParticle[] = [];
  const prefixes: (Morpheme & { slot: number })[] = [];
  const suffixes: (Morpheme & { slot: number })[] = [];
  let stem = input.stem ?? '';
  const hasHost = input.stem !== null;

  for (const feature of input.absorbed ?? []) {
    outcomes.push({
      feature,
      status: 'lexical',
      ruleIndex: null,
      description: `${feature.category}=${feature.value} is already part of the lexicon entry`
    });
  }

  for (const feature of input.features) {
    const selected = selectRule(feature, { pos: input.pos, lemma: input.lemma, stem }, morphology, ph, errors);
    if (!selected) {
      outcomes.push({
        feature,
        status: 'unmarked',
        ruleIndex: null,
        description: `${feature.category}=${feature.value}: no rule for ${input.pos}, left unmarked`
      });
      continue;
    }
    const { rule, ruleIndex } = selected;
    const label = ruleLabel(rule);
    const describe = (text: string) => `${feature.category}=${feature.value}: ${text}`;
    const needsHost = ['prefix', 'suffix', 'circumfix', 'reduplication', 'replace'].includes(rule.realization);
    if (needsHost && !hasHost) {
      outcomes.push({ feature, status: 'no_host', ruleIndex, description: describe(`${rule.realization} "${rule.form}" has no word to attach to`) });
      continue;
    }

    switch (rule.realization) {
      case 'prefix':
        prefixes.push({ text: rule.form, kind: 'prefix', label, ruleIndex, slot: rule.slot });
        outcomes.push({ feature, status: 'rule', ruleIndex, description: describe(`prefix ${rule.form}-`) });
        break;
      case 'suffix':
        suffixes.push({ text: rule.form, kind: 'suffix', label, ruleIndex, slot: rule.slot });
        outcomes.push({ feature, status: 'rule', ruleIndex, description: describe(`suffix -${rule.form}`) });
        break;
      case 'circumfix': {
        const [pre, suf] = splitPair(rule.form);
        prefixes.push({ text: pre, kind: 'prefix', label, ruleIndex, slot: rule.slot });
        suffixes.push({ text: suf, kind: 'suffix', label, ruleIndex, slot: rule.slot });
        outcomes.push({ feature, status: 'rule', ruleIndex, description: describe(`circumfix ${pre}-…-${suf}`) });
        break;
      }
      case 'reduplication':
        prefixes.push({ text: stem, kind: 'prefix', label, ruleIndex, slot: rule.slot });
        outcomes.push({ feature, status: 'rule', ruleIndex, description: describe('full reduplication of the stem') });
        break;
      case 'replace':
        outcomes.push({ feature, status: 'rule', ruleIndex, description: describe(`stem ${stem} replaced by ${rule.form}`) });
        stem = rule.form;
        break;
      case 'particle_before':
        particles.push({ form: rule.form, placement: 'before', label, slot: rule.slot, ruleIndex });
        outcomes.push({ feature, status: 'rule', ruleIndex, description: describe(`particle "${rule.form}" before the word`) });
        break;
      case 'particle_after':
        particles.push({ form: rule.form, placement: 'after', label, slot: rule.slot, ruleIndex });
        outcomes.push({ feature, status: 'rule', ruleIndex, description: describe(`particle "${rule.form}" after the word`) });
        break;
      case 'particle_both': {
        const [pre, post] = splitPair(rule.form);
        particles.push({ form: pre, placement: 'before', label, slot: rule.slot, ruleIndex });
        particles.push({ form: post, placement: 'after', label, slot: rule.slot, ruleIndex });
        outcomes.push({ feature, status: 'rule', ruleIndex, description: describe(`particles "${pre}" … "${post}" around the word`) });
        break;
      }
      case 'particle_clause_initial':
        particles.push({ form: rule.form, placement: 'clause_initial', label, slot: rule.slot, ruleIndex });
        outcomes.push({ feature, status: 'rule', ruleIndex, description: describe(`particle "${rule.form}" at the start of the clause`) });
        break;
      case 'particle_clause_final':
        particles.push({ form: rule.form, placement: 'clause_final', label, slot: rule.slot, ruleIndex });
        outcomes.push({ feature, status: 'rule', ruleIndex, description: describe(`particle "${rule.form}" at the end of the clause`) });
        break;
      case 'none':
        outcomes.push({ feature, status: 'rule', ruleIndex, description: describe('explicitly unmarked') });
        break;
    }
  }

  // Slot 1 sits next to the stem; higher slots sit further out.
  prefixes.sort((a, b) => b.slot - a.slot);
  suffixes.sort((a, b) => a.slot - b.slot);

  const morphemes: Morpheme[] = [
    ...(input.extraPrefixes ?? []),
    ...prefixes.map(({ slot: _slot, ...m }) => m),
    ...(hasHost ? [{ text: stem, kind: 'stem' as const, label: '', ruleIndex: null }] : []),
    ...suffixes.map(({ slot: _slot, ...m }) => m),
    ...(input.extraSuffixes ?? [])
  ].filter(m => m.text.length > 0);

  // Multi-word stems (e.g. "ba kerr") are joined without sandhi across their internal spaces.
  const joined = applyWordRules(morphemes.map(m => m.text), ph);
  errors.push(...joined.errors);

  return {
    word: hasHost ? joined.output : '',
    stem,
    morphemes,
    particles,
    outcomes,
    soundSteps: joined.steps,
    errors
  };
}
