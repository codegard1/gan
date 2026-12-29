import { z } from 'zod';
import {
  CorpusEntrySchema,
  CypherRuleSchema,
  GrammarSpecSchema,
  LexiconEntrySchema,
  OrthoRuleSchema
} from './types.js';

export type JsonValidationDomain = 'lexicon' | 'orthoRules' | 'cypherRules' | 'grammar' | 'corpus';

export type JsonValidationError = {
  path: string;
  message: string;
  line: number;
  column: number;
};

function computeJsonSyntaxLocation(content: string, message: string): { line: number; column: number } {
  const posMatch = /position\s+(\d+)/i.exec(message);
  if (!posMatch) return { line: 1, column: 1 };
  const pos = Number(posMatch[1]);
  const slice = content.slice(0, pos);
  const lines = slice.split('\n');
  return { line: lines.length, column: lines[lines.length - 1].length + 1 };
}

export function validateJsonPayload(domain: JsonValidationDomain, content: string): {
  valid: boolean;
  count: number;
  errors: JsonValidationError[];
  parsed?: unknown;
} {
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch (error) {
    const msg = (error as Error).message;
    const loc = computeJsonSyntaxLocation(content, msg);
    return {
      valid: false,
      count: 0,
      errors: [{ path: '$', message: msg, line: loc.line, column: loc.column }]
    };
  }

  const schemaMap: Record<JsonValidationDomain, z.ZodTypeAny> = {
    lexicon: z.array(LexiconEntrySchema),
    orthoRules: z.array(OrthoRuleSchema),
    cypherRules: z.array(CypherRuleSchema),
    grammar: GrammarSpecSchema,
    corpus: z.array(CorpusEntrySchema)
  };

  const result = schemaMap[domain].safeParse(raw);
  if (!result.success) {
    return {
      valid: false,
      count: 0,
      errors: result.error.issues.map(issue => ({
        path: issue.path.map(String).join('.') || '$',
        message: issue.message,
        line: 1,
        column: 1
      }))
    };
  }

  const count = Array.isArray(result.data) ? result.data.length : 1;
  return {
    valid: true,
    count,
    errors: [],
    parsed: result.data
  };
}
