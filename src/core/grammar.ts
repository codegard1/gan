import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { projectRoot } from '../db/client.js';
import { GrammarSpecSchema, type GrammarSpec, type ResolvedToken } from './types.js';

export function loadGrammar(path = resolve(projectRoot, 'data/seed/grammar.seed.json')): GrammarSpec {
  return GrammarSpecSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}

export function validateSentence(_tokens: ResolvedToken[]): { valid: boolean; issues: string[] } {
  return { valid: true, issues: [] };
}
