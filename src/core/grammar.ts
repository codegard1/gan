import type { DatabaseSync } from 'node:sqlite';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getDatabase, projectRoot } from '../db/client.js';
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

export function loadGrammar(path = resolve(projectRoot, 'data/seed/grammar.seed.json')): GrammarSpec {
  return GrammarSpecSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}

export function getGrammarSpec(
  db: DatabaseSync = getDatabase(),
  fallbackPath = resolve(projectRoot, 'data/seed/grammar.seed.json')
): GrammarSpec {
  const row = db.prepare('SELECT spec_json FROM grammar_spec WHERE id = 1').get() as { spec_json: string } | undefined;
  if (row) {
    return GrammarSpecSchema.parse(JSON.parse(row.spec_json));
  }
  if (existsSync(fallbackPath)) {
    return loadGrammar(fallbackPath);
  }
  return defaultGrammarSpec;
}

export function saveGrammarSpec(input: GrammarSpec, db: DatabaseSync = getDatabase()): GrammarSpec {
  const spec = GrammarSpecSchema.parse(input);
  db.prepare(`INSERT INTO grammar_spec (id, spec_json, updated_at)
    VALUES (1, ?, datetime('now'))
    ON CONFLICT(id) DO UPDATE SET spec_json = excluded.spec_json, updated_at = datetime('now')`)
    .run(JSON.stringify(spec));
  return spec;
}

export function validateSentence(_tokens: ResolvedToken[]): { valid: boolean; issues: string[] } {
  return { valid: true, issues: [] };
}
