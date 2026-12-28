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
  direction: z.enum(['encode', 'decode', 'both']).default('both'),
  glyphUrl: z.string().max(120_000).nullable().optional()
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
  if (val.glyphUrl) {
    const u = val.glyphUrl.trim();
    const ok = u.startsWith('/') || u.startsWith('https://') || u.startsWith('http://') || /^data:image\/(png|jpeg|jpg|gif|webp|svg\+xml);base64,/i.test(u);
    if (!ok) {
      ctx.addIssue({ code: 'custom', path: ['glyphUrl'], message: 'glyphUrl must be a relative path (/glyphs/...), http(s) URL, or base64 data:image URI' });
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

export const GrammarModifiersSchema = z.object({
  adverbPosition: z.enum(['after_verb', 'before_verb', 'clause_final']).default('after_verb'),
  adjectivePosition: z.enum(['after_noun', 'before_noun']).default('after_noun')
});

export const GrammarArticlesSchema = z.object({
  definite: z.string().nullable().default('se'),
  indefinite: z.string().nullable().default(null),
  position: z.enum(['before_noun', 'after_noun']).default('before_noun')
});

export const GrammarMoodCopulasSchema = z.object({
  position: z.enum(['after_subject', 'clause_initial', 'clause_final']).default('after_subject'),
  declarative: z.string().nullable().default(null),
  interrogative: z.string().nullable().default('eb'),
  subjunctive: z.string().nullable().default('at')
});

export const GrammarDegreeSchema = z.object({
  comparativePrefix: z.string().default('tso-'),
  superlativePrefix: z.string().default('tsola-')
});

export const GrammarSpecSchema = z.object({
  wordOrder: z.array(z.string()),
  affixSlots: z.array(z.string()),
  agreementRules: z.array(z.object({
    feature: z.string(),
    targets: z.array(z.string())
  })),
  modifiers: GrammarModifiersSchema.optional(),
  articles: GrammarArticlesSchema.optional(),
  moodCopulas: GrammarMoodCopulasSchema.optional(),
  degree: GrammarDegreeSchema.optional()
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
