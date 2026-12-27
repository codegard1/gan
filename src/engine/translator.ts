import type { DatabaseSync } from 'node:sqlite';
import { getDatabase } from '../db/client.js';
import { findEntry, resolveWord } from '../core/lexicon.js';
import { validateSentence } from '../core/grammar.js';
import { encode } from '../core/orthography.js';
import type { ResolvedToken } from '../core/types.js';

export function translateGlossesToConlang(glosses: string[], db: DatabaseSync = getDatabase()): {
  phonemic: string; script: string; tokens: ResolvedToken[]; grammarIssues: string[]; orthoWarnings: string[];
} {
  const phrase = glosses.length > 1 ? findEntry(glosses.join(' '), undefined, db) : undefined;
  const tokens = phrase?.isOverride ? [phrase] : glosses.map(gloss => resolveWord(gloss, undefined, db));
  const { issues } = validateSentence(tokens);
  const encoded = tokens.map(token => {
    const result = encode(token.phonemic, db);
    return { ...result, script: token.scriptForm ?? result.script };
  });
  return {
    phonemic: tokens.map(token => token.phonemic).join(' '),
    script: encoded.map(result => result.script).join(' '),
    tokens, grammarIssues: issues, orthoWarnings: encoded.flatMap(result => result.warnings)
  };
}
