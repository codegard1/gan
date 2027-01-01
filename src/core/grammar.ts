import type { ConlangStore } from './store.js';
import { EMPTY_MORPHOLOGY } from './morphology.js';
import { resolvePhonology, type ResolvedPhonology } from './phonology.js';
import {
  GrammarSpecSchema,
  NP_SLOTS,
  SyntaxSchema,
  type GrammarSpec,
  type MorphologySpec,
  type NpSlot,
  type PronounForm,
  type ResolvedToken,
  type SyntaxSpec
} from './types.js';

export type ResolvedGrammarConfig = {
  wordOrder: string[];
  affixSlots: string[];
  agreementRules: { feature: string; targets: string[] }[];
  modifiers: {
    adverbPosition: 'after_verb' | 'before_verb' | 'clause_final';
    adjectivePosition: 'after_noun' | 'before_noun';
  };
  articles: {
    definite: string | null;
    indefinite: string | null;
    position: 'before_noun' | 'after_noun';
  };
  moodCopulas: {
    position: 'after_subject' | 'clause_initial' | 'clause_final';
    declarative: string | null;
    interrogative: string | null;
    subjunctive: string | null;
  };
  degree: {
    comparativePrefix: string;
    superlativePrefix: string;
  };
  /** True once a morphology section exists and is not paused: English inflection is analysed into features. */
  featureAnalysis: boolean;
  morphology: MorphologySpec;
  phonology: ResolvedPhonology;
  syntax: SyntaxSpec;
  nounPhraseOrder: NpSlot[];
  pronouns: PronounForm[];
};

/** Build the full noun-phrase order, falling back to the article / adjective position settings. */
export function resolveNounPhraseOrder(spec: GrammarSpec): NpSlot[] {
  const explicit = spec.syntax?.nounPhraseOrder;
  if (explicit && explicit.length > 0) {
    const seen = new Set<NpSlot>();
    const order = explicit.filter(slot => (seen.has(slot) ? false : (seen.add(slot), true)));
    for (const slot of NP_SLOTS) {
      if (!seen.has(slot)) order.push(slot);
    }
    return order;
  }
  const articleFirst = (spec.articles?.position ?? 'before_noun') === 'before_noun';
  const adjectiveFirst = (spec.modifiers?.adjectivePosition ?? 'after_noun') === 'before_noun';
  const determiners: NpSlot[] = ['article', 'demonstrative', 'possessor'];
  const core: NpSlot[] = adjectiveFirst ? ['numeral', 'adjective', 'noun'] : ['numeral', 'noun', 'adjective'];
  return articleFirst ? [...determiners, ...core] : [...core, ...determiners];
}

export const defaultGrammarSpec: GrammarSpec = {
  wordOrder: ['verb', 'subject', 'object'],
  affixSlots: ['prefix', 'stem', 'suffix'],
  agreementRules: [],
  modifiers: {
    adverbPosition: 'after_verb',
    adjectivePosition: 'after_noun'
  },
  articles: {
    definite: 'se',
    indefinite: null,
    position: 'before_noun'
  },
  moodCopulas: {
    position: 'after_subject',
    declarative: null,
    interrogative: 'eb',
    subjunctive: 'at'
  },
  degree: {
    comparativePrefix: 'tso-',
    superlativePrefix: 'tsola-'
  }
};

/** Feature analysis is on when a Word forms section exists and has not been paused. */
export function isFeatureAnalysisOn(spec: Pick<GrammarSpec, 'morphology'>): boolean {
  return spec.morphology !== undefined && spec.morphology.enabled !== false;
}

export function resolveGrammarConfig(spec: GrammarSpec): ResolvedGrammarConfig {
  return {
    wordOrder: spec.wordOrder,
    affixSlots: spec.affixSlots,
    agreementRules: spec.agreementRules,
    modifiers: {
      adverbPosition: spec.modifiers?.adverbPosition ?? 'after_verb',
      adjectivePosition: spec.modifiers?.adjectivePosition ?? 'after_noun'
    },
    articles: {
      definite: spec.articles !== undefined ? spec.articles.definite : 'se',
      indefinite: spec.articles !== undefined ? spec.articles.indefinite : null,
      position: spec.articles?.position ?? 'before_noun'
    },
    moodCopulas: {
      position: spec.moodCopulas?.position ?? 'after_subject',
      declarative: spec.moodCopulas !== undefined ? spec.moodCopulas.declarative : null,
      interrogative: spec.moodCopulas !== undefined ? spec.moodCopulas.interrogative : 'eb',
      subjunctive: spec.moodCopulas !== undefined ? spec.moodCopulas.subjunctive : 'at'
    },
    degree: {
      comparativePrefix: spec.degree?.comparativePrefix ?? 'tso-',
      superlativePrefix: spec.degree?.superlativePrefix ?? 'tsola-'
    },
    featureAnalysis: isFeatureAnalysisOn(spec),
    morphology: spec.morphology ?? EMPTY_MORPHOLOGY,
    phonology: resolvePhonology(spec.phonology),
    syntax: spec.syntax ?? SyntaxSchema.parse({}),
    nounPhraseOrder: resolveNounPhraseOrder(spec),
    pronouns: spec.pronouns ?? []
  };
}

export function getGrammarSpec(store: ConlangStore): GrammarSpec {
  return store.grammar ?? defaultGrammarSpec;
}

export function saveGrammarSpec(input: GrammarSpec, store: ConlangStore): GrammarSpec {
  const spec = GrammarSpecSchema.parse(input);
  store.grammar = spec;
  store.grammarUpdatedAt = new Date().toISOString();
  return spec;
}

export function validateSentence(_tokens: ResolvedToken[]): { valid: boolean; issues: string[] } {
  return { valid: true, issues: [] };
}
