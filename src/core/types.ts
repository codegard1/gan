import { z } from 'zod';

export const LexiconEntrySchema = z.object({
  gloss: z.string().min(1),
  phonemic: z.string().min(1),
  scriptForm: z.string().nullable().optional(),
  pos: z.string().default('unknown'),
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
});
export type OrthoRule = z.output<typeof OrthoRuleSchema>;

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
