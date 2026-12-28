import type { ConlangStore } from './store.js';
import { GrammarSpecSchema, type GrammarSpec, type ResolvedToken } from './types.js';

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
};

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
    }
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
