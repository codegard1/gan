import type { DatabaseSync } from 'node:sqlite';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getDatabase, projectRoot } from '../db/client.js';
import { GrammarSpecSchema, type GrammarSpec, type ResolvedToken } from './types.js';

export const defaultGrammarSpec: GrammarSpec = {
  wordOrder: ['subject', 'verb', 'object'],
  affixSlots: ['prefix', 'stem', 'suffix'],
  agreementRules: []
};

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
