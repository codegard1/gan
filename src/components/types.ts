export type ApiMeta = {
  name: string;
  backend: 'sqlite' | 'mongodb';
  readOnly: boolean;
  syncedAt: string | null;
  netlifyIdentityEnabled: boolean;
  authRequired: boolean;
  authenticated: boolean;
  user: { email: string; roles: string[]; provider: 'netlify-identity' | 'token' } | null;
};

export type DomainSyncStatus = {
  dbCount: number;
  seedCount: number;
  added: number;
  removed: number;
  inSync: boolean;
};

export type SeedSyncStatus = {
  inSync: boolean;
  domains: {
    lexicon: DomainSyncStatus;
    orthoRules: DomainSyncStatus;
    cypherRules: DomainSyncStatus;
    grammar: DomainSyncStatus;
    corpus: DomainSyncStatus;
  };
};

export type LexiconRow = {
  id: number;
  gloss: string;
  phonemic: string;
  scriptForm: string | null;
  computedScript?: string;
  orthoWarnings?: string[];
  pos: string;
  isOverride: boolean;
  source: string;
  notes: string | null;
  updatedAt: string;
};

export type OrthoRuleRow = {
  id: number;
  phonemicSeq: string;
  scriptSeq: string;
  contextLeft: string | null;
  contextRight: string | null;
  priority: number;
  direction: 'encode' | 'decode' | 'both';
  glyphUrl: string | null;
};

export type CypherRuleRow = {
  id: number;
  ruleType: 'char_map' | 'prefix' | 'suffix' | 'sound_change';
  pattern: string;
  replacement: string;
  priority: number;
  enabled: boolean;
  notes: string | null;
};

export type GrammarSpecData = {
  wordOrder: string[];
  affixSlots: string[];
  agreementRules: { feature: string; targets: string[] }[];
  modifiers?: {
    adverbPosition: 'after_verb' | 'before_verb' | 'clause_final';
    adjectivePosition: 'after_noun' | 'before_noun';
  };
  articles?: {
    definite: string | null;
    indefinite: string | null;
    position: 'before_noun' | 'after_noun';
  };
  moodCopulas?: {
    position: 'after_subject' | 'clause_initial' | 'clause_final';
    declarative: string | null;
    interrogative: string | null;
    subjunctive: string | null;
  };
  degree?: {
    comparativePrefix: string;
    superlativePrefix: string;
  };
};

export type CorpusRow = {
  id: number;
  english: string;
  phonemic: string | null;
  rawScript: string | null;
  interlinearGloss: string | null;
  needsReview: boolean;
  reviewReason: string | null;
  createdAt: string;
};

export type ConsistencyReport = {
  checkedCount: number;
  roundTripIssues: { id: number; gloss: string; phonemic: string; script: string; decoded: string[] }[];
  collisions: { script: string; phonemes: string[] }[];
};

export type JsonDomain = 'lexicon' | 'orthoRules' | 'cypherRules' | 'grammar' | 'corpus';

export const BUILTIN_GLYPHS = [
  { label: 'a', url: '/glyphs/a.svg' },
  { label: 'e', url: '/glyphs/e.svg' },
  { label: 'i', url: '/glyphs/i.svg' },
  { label: 'o', url: '/glyphs/o.svg' },
  { label: 'u', url: '/glyphs/u.svg' },
  { label: 'k', url: '/glyphs/k.svg' },
  { label: 'm', url: '/glyphs/m.svg' },
  { label: 'n', url: '/glyphs/n.svg' },
  { label: 'r', url: '/glyphs/r.svg' },
  { label: 's', url: '/glyphs/s.svg' },
  { label: 'ts', url: '/glyphs/ts.svg' },
  { label: 'z', url: '/glyphs/z.svg' }
];
