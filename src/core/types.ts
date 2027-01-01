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

/* ---------------- Phonology ---------------- */

export const PhonemeSchema = z.object({
  symbol: z.string().min(1),
  ipa: z.string().nullable().optional(),
  kind: z.enum(['consonant', 'vowel']).default('consonant'),
  notes: z.string().nullable().optional()
});
export type Phoneme = z.output<typeof PhonemeSchema>;

export const PhonemeClassSchema = z.object({
  name: z.string().regex(/^[A-Z][A-Za-z0-9]*$/, 'Class names start with a capital letter (e.g. N, Stop)'),
  members: z.array(z.string().min(1)).default([]),
  notes: z.string().nullable().optional()
});
export type PhonemeClass = z.output<typeof PhonemeClassSchema>;

export const SoundRuleSchema = z.object({
  name: z.string().default(''),
  target: z.string().default(''),
  replacement: z.string().default(''),
  left: z.string().nullable().optional(),
  right: z.string().nullable().optional(),
  scope: z.enum(['word', 'phrase']).default('word'),
  enabled: z.boolean().default(true),
  notes: z.string().nullable().optional()
});
export type SoundRule = z.output<typeof SoundRuleSchema>;

export const PhonotacticConstraintSchema = z.object({
  pattern: z.string().min(1),
  message: z.string().nullable().optional()
});
export type PhonotacticConstraint = z.output<typeof PhonotacticConstraintSchema>;

export const PhonologySchema = z.object({
  phonemes: z.array(PhonemeSchema).default([]),
  classes: z.array(PhonemeClassSchema).default([]),
  syllableShapes: z.array(z.string().min(1)).default([]),
  forbidden: z.array(PhonotacticConstraintSchema).default([]),
  rules: z.array(SoundRuleSchema).default([]),
  stress: z.enum(['none', 'initial', 'penultimate', 'final']).default('none')
});
export type PhonologySpec = z.output<typeof PhonologySchema>;

/* ---------------- Morphology ---------------- */

/** Feature vocabulary emitted by the English analyser. Rules only fire for these values. */
export const FEATURE_VOCABULARY: Record<string, { label: string; values: { value: string; label: string }[]; hosts: string[] }> = {
  tense: {
    label: 'Tense',
    hosts: ['verb', 'copula'],
    values: [
      { value: 'past', label: 'past (walked, did walk)' },
      { value: 'present', label: 'present (walks)' },
      { value: 'future', label: 'future (will walk)' }
    ]
  },
  aspect: {
    label: 'Aspect',
    hosts: ['verb', 'copula'],
    values: [
      { value: 'progressive', label: 'progressive (is walking)' },
      { value: 'perfect', label: 'perfect (has walked)' }
    ]
  },
  polarity: {
    label: 'Negation',
    hosts: ['verb', 'copula'],
    values: [{ value: 'negative', label: 'negative (not, n\'t)' }]
  },
  voice: {
    label: 'Voice',
    hosts: ['verb'],
    values: [{ value: 'passive', label: 'passive (was seen)' }]
  },
  mood: {
    label: 'Mood',
    hosts: ['verb', 'copula'],
    values: [
      { value: 'imperative', label: 'imperative (Go!)' },
      { value: 'interrogative', label: 'interrogative (question)' },
      { value: 'subjunctive', label: 'subjunctive (may ...)' }
    ]
  },
  form: {
    label: 'Verb form',
    hosts: ['verb', 'adjective', 'noun'],
    values: [
      { value: 'infinitive', label: 'infinitive (to walk)' },
      { value: 'gerund', label: 'gerund / -ing form (walking)' },
      { value: 'past_participle', label: 'past participle (walked, seen)' }
    ]
  },
  agreement: {
    label: 'Subject agreement',
    hosts: ['verb', 'copula'],
    values: [
      { value: '1sg', label: '1st singular (I)' },
      { value: '2sg', label: '2nd singular (you)' },
      { value: '3sg', label: '3rd singular (he / she / it / noun)' },
      { value: '1pl', label: '1st plural (we)' },
      { value: '2pl', label: '2nd plural (you all)' },
      { value: '3pl', label: '3rd plural (they / plural noun)' }
    ]
  },
  number: {
    label: 'Number',
    hosts: ['noun', 'pronoun', 'adjective', 'article'],
    values: [
      { value: 'plural', label: 'plural (dogs)' },
      { value: 'singular', label: 'singular (dog)' }
    ]
  },
  case: {
    label: 'Case / role',
    hosts: ['noun', 'pronoun', 'adjective', 'article'],
    values: [
      { value: 'subject', label: 'subject' },
      { value: 'object', label: 'direct object' },
      { value: 'indirect', label: 'recipient (give ME the ball)' },
      { value: 'oblique', label: 'object of an adposition' },
      { value: 'possessor', label: 'possessor (the man\'s, my)' }
    ]
  },
  definiteness: {
    label: 'Definiteness',
    hosts: ['noun', 'adjective'],
    values: [
      { value: 'definite', label: 'definite (the dog)' },
      { value: 'indefinite', label: 'indefinite (a dog)' }
    ]
  }
};

export const MORPH_REALIZATIONS = [
  'prefix',
  'suffix',
  'circumfix',
  'particle_before',
  'particle_after',
  'particle_both',
  'particle_clause_initial',
  'particle_clause_final',
  'reduplication',
  'replace',
  'none'
] as const;
export type MorphRealization = typeof MORPH_REALIZATIONS[number];

export const MorphRuleSchema = z.object({
  label: z.string().default(''),
  category: z.string().min(1),
  value: z.string().min(1),
  appliesTo: z.array(z.string().min(1)).default([]),
  realization: z.enum(MORPH_REALIZATIONS).default('suffix'),
  form: z.string().default(''),
  condition: z.string().nullable().optional(),
  lemmas: z.array(z.string().min(1)).default([]),
  slot: z.number().int().min(1).default(1),
  priority: z.number().int().default(100),
  enabled: z.boolean().default(true),
  notes: z.string().nullable().optional()
});
export type MorphRule = z.output<typeof MorphRuleSchema>;

export const MorphologySchema = z.object({
  /** Set to false to pause feature analysis while keeping the rules. Absent means on. */
  enabled: z.boolean().optional(),
  lemmatizeInflections: z.boolean().default(true),
  rules: z.array(MorphRuleSchema).default([])
});
export type MorphologySpec = z.output<typeof MorphologySchema>;

/* ---------------- Syntax & pronouns ---------------- */

export const NP_SLOTS = ['article', 'demonstrative', 'possessor', 'numeral', 'adjective', 'noun'] as const;
export type NpSlot = typeof NP_SLOTS[number];

export const SyntaxSchema = z.object({
  nounPhraseOrder: z.array(z.enum(NP_SLOTS)).optional(),
  adpositionPosition: z.enum(['before_np', 'after_np']).default('before_np'),
  possessorLinker: z.string().nullable().default(null),
  whPosition: z.enum(['fronted', 'in_situ', 'clause_final']).default('fronted'),
  moodParticleInWhQuestions: z.boolean().default(true),
  dropSubjectPronouns: z.boolean().default(false)
});
export type SyntaxSpec = z.output<typeof SyntaxSchema>;

export const PronounFormSchema = z.object({
  person: z.enum(['1', '2', '3']),
  number: z.enum(['sg', 'pl']),
  gender: z.enum(['any', 'm', 'f', 'n']).default('any'),
  case: z.enum(['any', 'subject', 'object', 'oblique', 'possessor', 'reflexive']).default('any'),
  form: z.string().min(1),
  notes: z.string().nullable().optional()
});
export type PronounForm = z.output<typeof PronounFormSchema>;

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
  degree: GrammarDegreeSchema.optional(),
  phonology: PhonologySchema.optional(),
  morphology: MorphologySchema.optional(),
  syntax: SyntaxSchema.optional(),
  pronouns: z.array(PronounFormSchema).optional()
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
