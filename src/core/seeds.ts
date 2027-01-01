import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { addCorpusEntry, listCorpusEntries } from './corpus.js';
import { listCypherRules } from './cypher.js';
import { defaultGrammarSpec, getGrammarSpec, saveGrammarSpec } from './grammar.js';
import { listLexiconEntries } from './lexicon.js';
import { listOrthoRules } from './orthography.js';
import type { ConlangStore } from './store.js';
import {
  CorpusEntrySchema,
  CypherRuleSchema,
  GrammarSpecSchema,
  LexiconEntrySchema,
  OrthoRuleSchema,
  type CorpusEntry,
  type CypherRuleInput,
  type GrammarSpec,
  type LexiconEntry,
  type OrthoRule
} from './types.js';

function resolveProjectRoot(): string {
  const cwd = process.cwd();
  if (existsSync(resolve(cwd, 'data/seed'))) return cwd;
  try {
    const dir = dirname(fileURLToPath(import.meta.url));
    return resolve(dir, '..', '..');
  } catch {
    return cwd;
  }
}

export const projectRoot = resolveProjectRoot();
export const defaultSeedDir = resolve(projectRoot, 'data/seed');

export type CanonicalLexiconSeed = {
  gloss: string;
  phonemic: string;
  scriptForm?: string;
  pos: string;
  isOverride?: boolean;
  source?: string;
  notes?: string;
};

export type CanonicalOrthoRuleSeed = {
  phonemicSeq: string;
  scriptSeq: string;
  contextLeft?: string;
  contextRight?: string;
  priority: number;
  direction: 'encode' | 'decode' | 'both';
  glyphUrl?: string;
};

export type CanonicalCypherRuleSeed = {
  ruleType: 'char_map' | 'prefix' | 'suffix' | 'sound_change';
  pattern: string;
  replacement: string;
  priority: number;
  enabled?: boolean;
  notes?: string;
};

export type CanonicalCorpusSeed = {
  english: string;
  phonemic?: string;
  rawScript?: string;
  interlinearGloss?: string;
  needsReview?: boolean;
  reviewReason?: string;
};

export type SeedBundle = {
  lexicon: CanonicalLexiconSeed[];
  orthoRules: CanonicalOrthoRuleSeed[];
  cypherRules: CanonicalCypherRuleSeed[];
  grammar: GrammarSpec;
  corpus: CanonicalCorpusSeed[];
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

function compareStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function canonicalizeLexicon(entries: (LexiconEntry & { isOverride?: boolean; source?: string })[]): CanonicalLexiconSeed[] {
  return entries
    .map(raw => LexiconEntrySchema.parse(raw))
    .map(entry => ({
      gloss: entry.gloss,
      phonemic: entry.phonemic,
      ...(entry.scriptForm ? { scriptForm: entry.scriptForm } : {}),
      pos: entry.pos,
      ...(entry.isOverride === false ? { isOverride: false } : {}),
      ...(entry.source && entry.source !== 'manual' ? { source: entry.source } : {}),
      ...(entry.notes ? { notes: entry.notes } : {})
    }))
    .sort((a, b) =>
      compareStr(a.gloss, b.gloss) ||
      compareStr(a.pos, b.pos) ||
      compareStr(a.phonemic, b.phonemic)
    );
}

function canonicalizeOrthoRules(rules: (OrthoRule | z.input<typeof OrthoRuleSchema>)[]): CanonicalOrthoRuleSeed[] {
  return rules
    .map(raw => OrthoRuleSchema.parse(raw))
    .map(rule => ({
      phonemicSeq: rule.phonemicSeq,
      scriptSeq: rule.scriptSeq,
      ...(rule.contextLeft ? { contextLeft: rule.contextLeft } : {}),
      ...(rule.contextRight ? { contextRight: rule.contextRight } : {}),
      priority: rule.priority,
      direction: rule.direction,
      ...(rule.glyphUrl ? { glyphUrl: rule.glyphUrl } : {})
    }))
    .sort((a, b) =>
      a.priority - b.priority ||
      compareStr(a.phonemicSeq, b.phonemicSeq) ||
      compareStr(a.scriptSeq, b.scriptSeq) ||
      compareStr(a.contextLeft ?? '', b.contextLeft ?? '') ||
      compareStr(a.contextRight ?? '', b.contextRight ?? '') ||
      compareStr(a.direction, b.direction)
    );
}

function canonicalizeCypherRules(rules: CypherRuleInput[]): CanonicalCypherRuleSeed[] {
  return rules
    .map(raw => CypherRuleSchema.parse(raw))
    .map((rule, index) => ({
      index,
      item: {
        ruleType: rule.ruleType,
        pattern: rule.pattern,
        replacement: rule.replacement,
        priority: rule.priority,
        ...(rule.enabled === false ? { enabled: false } : {}),
        ...(rule.notes ? { notes: rule.notes } : {})
      } satisfies CanonicalCypherRuleSeed
    }))
    .sort((a, b) => a.item.priority - b.item.priority || a.index - b.index)
    .map(entry => entry.item);
}

function canonicalizeGrammar(spec: GrammarSpec): GrammarSpec {
  const parsed = GrammarSpecSchema.parse(spec);
  return {
    wordOrder: parsed.wordOrder,
    affixSlots: parsed.affixSlots,
    agreementRules: parsed.agreementRules.map(rule => ({
      feature: rule.feature,
      targets: rule.targets
    })),
    ...(parsed.modifiers ? {
      modifiers: {
        adverbPosition: parsed.modifiers.adverbPosition,
        adjectivePosition: parsed.modifiers.adjectivePosition
      }
    } : {}),
    ...(parsed.articles ? {
      articles: {
        definite: parsed.articles.definite,
        indefinite: parsed.articles.indefinite,
        position: parsed.articles.position
      }
    } : {}),
    ...(parsed.moodCopulas ? {
      moodCopulas: {
        position: parsed.moodCopulas.position,
        declarative: parsed.moodCopulas.declarative,
        interrogative: parsed.moodCopulas.interrogative,
        subjunctive: parsed.moodCopulas.subjunctive
      }
    } : {}),
    ...(parsed.degree ? {
      degree: {
        comparativePrefix: parsed.degree.comparativePrefix,
        superlativePrefix: parsed.degree.superlativePrefix
      }
    } : {}),
    ...(parsed.phonology ? { phonology: parsed.phonology } : {}),
    ...(parsed.morphology ? { morphology: parsed.morphology } : {}),
    ...(parsed.syntax ? { syntax: parsed.syntax } : {}),
    ...(parsed.pronouns ? { pronouns: parsed.pronouns } : {})
  };
}

function canonicalizeCorpus(entries: CorpusEntry[]): CanonicalCorpusSeed[] {
  return entries
    .map(raw => CorpusEntrySchema.parse(raw))
    .map(entry => ({
      english: entry.english,
      ...(entry.phonemic ? { phonemic: entry.phonemic } : {}),
      ...(entry.rawScript ? { rawScript: entry.rawScript } : {}),
      ...(entry.interlinearGloss ? { interlinearGloss: entry.interlinearGloss } : {}),
      ...(entry.needsReview ? { needsReview: true } : {}),
      ...(entry.reviewReason ? { reviewReason: entry.reviewReason } : {})
    }))
    .sort((a, b) =>
      compareStr(a.english, b.english) ||
      compareStr(a.phonemic ?? '', b.phonemic ?? '') ||
      compareStr(a.rawScript ?? '', b.rawScript ?? '') ||
      compareStr(a.interlinearGloss ?? '', b.interlinearGloss ?? '')
    );
}

export function canonicalizeSeedBundle(bundle: {
  lexicon: (LexiconEntry & { isOverride?: boolean; source?: string })[];
  orthoRules: (OrthoRule | z.input<typeof OrthoRuleSchema>)[];
  cypherRules: CypherRuleInput[];
  grammar: GrammarSpec;
  corpus: CorpusEntry[];
}): SeedBundle {
  return {
    lexicon: canonicalizeLexicon(bundle.lexicon),
    orthoRules: canonicalizeOrthoRules(bundle.orthoRules),
    cypherRules: canonicalizeCypherRules(bundle.cypherRules),
    grammar: canonicalizeGrammar(bundle.grammar),
    corpus: canonicalizeCorpus(bundle.corpus)
  };
}

function readJsonFile(path: string, fallback?: unknown): unknown {
  if (!existsSync(path)) {
    if (fallback !== undefined) return fallback;
    throw new Error(`Missing seed file: ${path}`);
  }
  return JSON.parse(readFileSync(path, 'utf8'));
}

function writeJsonAtomic(path: string, data: unknown): void {
  const tmpPath = `${path}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  renameSync(tmpPath, path);
}

export function readSeedBundle(seedDir: string = defaultSeedDir): SeedBundle {
  const lexicon = z.array(LexiconEntrySchema).parse(readJsonFile(resolve(seedDir, 'lexicon.seed.json'), []));
  const orthoRules = z.array(OrthoRuleSchema).parse(readJsonFile(resolve(seedDir, 'ortho_rules.seed.json'), []));
  const cypherRules = z.array(CypherRuleSchema).parse(readJsonFile(resolve(seedDir, 'cypher_rules.seed.json'), []));
  const grammar = GrammarSpecSchema.parse(readJsonFile(resolve(seedDir, 'grammar.seed.json'), defaultGrammarSpec));
  const corpus = z.array(CorpusEntrySchema).parse(readJsonFile(resolve(seedDir, 'corpus.seed.json'), []));

  return canonicalizeSeedBundle({ lexicon, orthoRules, cypherRules, grammar, corpus });
}

export function writeSeedBundle(
  bundle: SeedBundle,
  seedDir: string = defaultSeedDir
): {
  seedDir: string;
  files: string[];
  counts: { lexicon: number; orthoRules: number; cypherRules: number; corpus: number };
} {
  mkdirSync(seedDir, { recursive: true });
  const canonical = canonicalizeSeedBundle(bundle);
  const targets: [string, unknown][] = [
    ['lexicon.seed.json', canonical.lexicon],
    ['ortho_rules.seed.json', canonical.orthoRules],
    ['cypher_rules.seed.json', canonical.cypherRules],
    ['grammar.seed.json', canonical.grammar],
    ['corpus.seed.json', canonical.corpus]
  ];

  for (const [filename, payload] of targets) {
    writeJsonAtomic(resolve(seedDir, filename), payload);
  }

  return {
    seedDir,
    files: targets.map(([name]) => name),
    counts: {
      lexicon: canonical.lexicon.length,
      orthoRules: canonical.orthoRules.length,
      cypherRules: canonical.cypherRules.length,
      corpus: canonical.corpus.length
    }
  };
}

export function exportStoreBundle(store: ConlangStore): SeedBundle {
  return canonicalizeSeedBundle({
    lexicon: listLexiconEntries({}, store),
    orthoRules: listOrthoRules(store),
    cypherRules: listCypherRules(store),
    grammar: getGrammarSpec(store),
    corpus: listCorpusEntries(store)
  });
}

export function seedStore(options: {
  store: ConlangStore;
  seedDir?: string;
  bundle?: SeedBundle;
  reset?: boolean;
}): {
  mode: 'additive' | 'reset';
  counts: { lexicon: number; orthoRules: number; cypherRules: number; corpus: number };
} {
  const { store } = options;
  const reset = options.reset ?? false;
  const bundle = options.bundle ?? readSeedBundle(options.seedDir ?? defaultSeedDir);
  const now = new Date().toISOString();

  if (reset) {
    store.lexicon = [];
    store.orthoRules = [];
    store.cypherRules = [];
    store.corpus = [];
    store.grammar = null;
    store.grammarUpdatedAt = null;
    store.bumpLexiconVersion();
  }

  // Seed orthography rules BEFORE corpus so corpus script validation uses the seeded rules.
  for (const rule of bundle.orthoRules) {
    const contextLeft = rule.contextLeft ?? null;
    const contextRight = rule.contextRight ?? null;
    if (reset) {
      store.orthoRules.push({
        id: store.allocateId('orthoRules'),
        phonemicSeq: rule.phonemicSeq,
        scriptSeq: rule.scriptSeq,
        contextLeft,
        contextRight,
        priority: rule.priority,
        direction: rule.direction,
        glyphUrl: rule.glyphUrl ?? null
      });
    } else {
      const existing = store.orthoRules.find(
        r => r.phonemicSeq === rule.phonemicSeq &&
          r.scriptSeq === rule.scriptSeq &&
          r.contextLeft === contextLeft &&
          r.contextRight === contextRight &&
          r.priority === rule.priority &&
          r.direction === rule.direction
      );
      if (!existing) {
        store.orthoRules.push({
          id: store.allocateId('orthoRules'),
          phonemicSeq: rule.phonemicSeq,
          scriptSeq: rule.scriptSeq,
          contextLeft,
          contextRight,
          priority: rule.priority,
          direction: rule.direction,
          glyphUrl: rule.glyphUrl ?? null
        });
      } else if (rule.glyphUrl && existing.glyphUrl === null) {
        existing.glyphUrl = rule.glyphUrl;
      }
    }
  }

  for (const rule of bundle.cypherRules) {
    const enabled = rule.enabled ?? true;
    const notes = rule.notes ?? null;
    if (reset) {
      store.cypherRules.push({
        id: store.allocateId('cypherRules'),
        ruleType: rule.ruleType,
        pattern: rule.pattern,
        replacement: rule.replacement,
        priority: rule.priority,
        enabled,
        notes
      });
    } else {
      const exists = store.cypherRules.some(
        r => r.ruleType === rule.ruleType &&
          r.pattern === rule.pattern &&
          r.replacement === rule.replacement &&
          r.priority === rule.priority &&
          r.enabled === enabled &&
          r.notes === notes
      );
      if (!exists) {
        store.cypherRules.push({
          id: store.allocateId('cypherRules'),
          ruleType: rule.ruleType,
          pattern: rule.pattern,
          replacement: rule.replacement,
          priority: rule.priority,
          enabled,
          notes
        });
      }
    }
  }

  let lexChanged = false;
  for (const entry of bundle.lexicon) {
    const isOverride = entry.isOverride ?? true;
    if (reset) {
      store.lexicon.push({
        id: store.allocateId('lexicon'),
        gloss: entry.gloss,
        phonemic: entry.phonemic,
        scriptForm: entry.scriptForm ?? null,
        pos: entry.pos,
        isOverride,
        source: entry.source ?? (isOverride ? 'manual' : 'cypher'),
        notes: entry.notes ?? null,
        updatedAt: now
      });
      lexChanged = true;
    } else if (isOverride) {
      const exists = store.lexicon.some(l => l.gloss === entry.gloss && l.pos === entry.pos && l.isOverride);
      if (!exists) {
        store.lexicon.push({
          id: store.allocateId('lexicon'),
          gloss: entry.gloss,
          phonemic: entry.phonemic,
          scriptForm: entry.scriptForm ?? null,
          pos: entry.pos,
          isOverride: true,
          source: entry.source ?? 'manual',
          notes: entry.notes ?? null,
          updatedAt: now
        });
        lexChanged = true;
      }
    } else {
      const exists = store.lexicon.some(l => l.gloss === entry.gloss && l.pos === entry.pos);
      if (!exists) {
        store.lexicon.push({
          id: store.allocateId('lexicon'),
          gloss: entry.gloss,
          phonemic: entry.phonemic,
          scriptForm: entry.scriptForm ?? null,
          pos: entry.pos,
          isOverride: false,
          source: entry.source ?? 'cypher',
          notes: entry.notes ?? null,
          updatedAt: now
        });
        lexChanged = true;
      }
    }
  }
  if (lexChanged) store.bumpLexiconVersion();

  for (const entry of bundle.corpus) {
    if (reset) {
      addCorpusEntry(entry, store);
    } else {
      const exists = store.corpus.some(
        c => c.english === entry.english &&
          c.phonemic === (entry.phonemic ?? null) &&
          c.rawScript === (entry.rawScript ?? null)
      );
      if (!exists) addCorpusEntry(entry, store);
    }
  }

  if (reset || !store.grammar) {
    saveGrammarSpec(bundle.grammar, store);
  }

  return {
    mode: reset ? 'reset' : 'additive',
    counts: {
      lexicon: bundle.lexicon.length,
      orthoRules: bundle.orthoRules.length,
      cypherRules: bundle.cypherRules.length,
      corpus: bundle.corpus.length
    }
  };
}

export function persistSeeds(options: { store: ConlangStore; seedDir?: string }): {
  seedDir: string;
  files: string[];
  counts: { lexicon: number; orthoRules: number; cypherRules: number; corpus: number };
} {
  const bundle = exportStoreBundle(options.store);
  return writeSeedBundle(bundle, options.seedDir ?? defaultSeedDir);
}

export function diffMultiset(dbItems: unknown[], seedItems: unknown[]): DomainSyncStatus {
  const counts = new Map<string, number>();
  for (const item of seedItems) {
    const key = JSON.stringify(item);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let added = 0;
  for (const item of dbItems) {
    const key = JSON.stringify(item);
    const remaining = counts.get(key) ?? 0;
    if (remaining > 0) {
      counts.set(key, remaining - 1);
    } else {
      added += 1;
    }
  }
  let removed = 0;
  for (const remaining of counts.values()) {
    removed += remaining;
  }
  return {
    dbCount: dbItems.length,
    seedCount: seedItems.length,
    added,
    removed,
    inSync: added === 0 && removed === 0
  };
}

export function diffGrammar(dbGrammar: GrammarSpec, seedGrammar: GrammarSpec): DomainSyncStatus {
  const inSync = JSON.stringify(dbGrammar) === JSON.stringify(seedGrammar);
  return {
    dbCount: 1,
    seedCount: 1,
    added: inSync ? 0 : 1,
    removed: inSync ? 0 : 1,
    inSync
  };
}

export function diffSeedBundles(source: SeedBundle, target: SeedBundle): SeedSyncStatus {
  const domains = {
    lexicon: diffMultiset(source.lexicon, target.lexicon),
    orthoRules: diffMultiset(source.orthoRules, target.orthoRules),
    cypherRules: diffMultiset(source.cypherRules, target.cypherRules),
    grammar: diffGrammar(source.grammar, target.grammar),
    corpus: diffMultiset(source.corpus, target.corpus)
  };
  const inSync = Object.values(domains).every(domain => domain.inSync);
  return { inSync, domains };
}

export function getSeedSyncStatus(options: { store: ConlangStore; seedDir?: string }): SeedSyncStatus {
  const seedDir = options.seedDir ?? defaultSeedDir;
  const dbBundle = exportStoreBundle(options.store);
  const seedBundle = readSeedBundle(seedDir);
  return diffSeedBundles(dbBundle, seedBundle);
}
