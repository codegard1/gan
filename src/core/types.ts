import { z } from 'zod';

export const LexiconEntrySchema = z.object({
  gloss: z.string().min(1),
  phonemic: z.string().min(1),
  scriptForm: z.string().nullable().optional(),
  pos: z.string().default('unknown'),
  isOverride: z.boolean().optional(),
  source: z.string().min(1).optional(),
  notes: z.string().nullable().optional()
});
export type LexiconEntry = z.input<typeof LexiconEntrySchema>;
export type ResolvedToken = {
  gloss: string;
  phonemic: string;
  scriptForm: string | null;
  pos: string;
  source: string;
  isOverride: boolean;
};

export const OrthoRuleSchema = z.object({
  phonemicSeq: z.string().min(1),
  scriptSeq: z.string().min(1),
  contextLeft: z.string().nullable().optional(),
  contextRight: z.string().nullable().optional(),
  priority: z.number().int().default(100),
  direction: z.enum(['encode', 'decode', 'both']).default('both')
}).superRefine((val, ctx) => {
  if (val.contextLeft) {
    try {
      new RegExp(`(?:${val.contextLeft})$`, 'u');
    } catch (error) {
      ctx.addIssue({ code: 'custom', path: ['contextLeft'], message: `Invalid contextLeft regex: ${(error as Error).message}` });
    }
  }
  if (val.contextRight) {
    try {
      new RegExp(`^(?:${val.contextRight})`, 'u');
    } catch (error) {
      ctx.addIssue({ code: 'custom', path: ['contextRight'], message: `Invalid contextRight regex: ${(error as Error).message}` });
    }
  }
});
export type OrthoRule = z.output<typeof OrthoRuleSchema>;

export const CypherRuleTypeSchema = z.enum(['char_map', 'prefix', 'suffix', 'sound_change']);
export type CypherRuleType = z.infer<typeof CypherRuleTypeSchema>;

export const CypherRuleSchema = z.object({
  ruleType: CypherRuleTypeSchema,
  pattern: z.string().default(''),
  replacement: z.string().default(''),
  priority: z.number().int().default(100),
  enabled: z.boolean().default(true),
  notes: z.string().nullable().optional()
}).superRefine((val, ctx) => {
  if ((val.ruleType === 'char_map' || val.ruleType === 'sound_change') && val.pattern.length === 0) {
    ctx.addIssue({ code: 'custom', path: ['pattern'], message: `pattern is required for ${val.ruleType} rules` });
  }
  if (val.ruleType === 'sound_change' && val.pattern.length > 0) {
    try {
      new RegExp(val.pattern, 'g');
    } catch (error) {
      ctx.addIssue({ code: 'custom', path: ['pattern'], message: `Invalid sound_change regex: ${(error as Error).message}` });
    }
  }
});
export type CypherRule = z.output<typeof CypherRuleSchema>;
export type CypherRuleInput = z.input<typeof CypherRuleSchema>;

export const GrammarSpecSchema = z.object({
  wordOrder: z.array(z.string()),
  affixSlots: z.array(z.string()),
  agreementRules: z.array(z.object({
    feature: z.string(),
    targets: z.array(z.string())
  }))
});
export type GrammarSpec = z.infer<typeof GrammarSpecSchema>;

export const CorpusEntrySchema = z.object({
  english: z.string().min(1),
  phonemic: z.string().nullable().optional(),
  rawScript: z.string().nullable().optional(),
  interlinearGloss: z.string().nullable().optional(),
  needsReview: z.boolean().default(false),
  reviewReason: z.string().nullable().optional()
});
export type CorpusEntry = z.input<typeof CorpusEntrySchema>;
