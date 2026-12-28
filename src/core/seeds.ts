import type { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { getDatabase, projectRoot } from '../db/client.js';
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
import { addCorpusEntry, listCorpusEntries } from './corpus.js';
import { listCypherRules } from './cypher.js';
import { defaultGrammarSpec, getGrammarSpec, saveGrammarSpec } from './grammar.js';
import { listLexiconEntries } from './lexicon.js';
import { listOrthoRules } from './orthography.js';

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
    .map(entry => {
      const out: CanonicalLexiconSeed = {
        gloss: entry.gloss,
        phonemic: entry.phonemic,
        ...(entry.scriptForm ? { scriptForm: entry.scriptForm } : {}),
        pos: entry.pos,
        ...(entry.isOverride === false ? { isOverride: false } : {}),
        ...(entry.source && entry.source !== 'manual' ? { source: entry.source } : {}),
        ...(entry.notes ? { notes: entry.notes } : {})
      };
      return out;
    })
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
    } : {})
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

  return {
    lexicon: canonicalizeLexicon(lexicon),
    orthoRules: canonicalizeOrthoRules(orthoRules),
    cypherRules: canonicalizeCypherRules(cypherRules),
    grammar: canonicalizeGrammar(grammar),
    corpus: canonicalizeCorpus(corpus)
  };
}

export function exportDatabaseBundle(
  db: DatabaseSync = getDatabase(),
  seedDir: string = defaultSeedDir
): SeedBundle {
  return {
    lexicon: canonicalizeLexicon(listLexiconEntries({}, db)),
    orthoRules: canonicalizeOrthoRules(listOrthoRules(db)),
    cypherRules: canonicalizeCypherRules(listCypherRules(db)),
    grammar: canonicalizeGrammar(getGrammarSpec(db, resolve(seedDir, 'grammar.seed.json'))),
    corpus: canonicalizeCorpus(listCorpusEntries(db))
  };
}

export function seedDatabase(options: { db?: DatabaseSync; seedDir?: string; reset?: boolean } = {}): {
  mode: 'additive' | 'reset';
  counts: { lexicon: number; orthoRules: number; cypherRules: number; corpus: number };
} {
  const db = options.db ?? getDatabase();
  const seedDir = options.seedDir ?? defaultSeedDir;
  const reset = options.reset ?? false;
  const bundle = readSeedBundle(seedDir);

  db.exec('BEGIN');
  try {
    if (reset) {
      db.exec('DELETE FROM corpus; DELETE FROM lexicon; DELETE FROM ortho_rules; DELETE FROM cypher_rules; DELETE FROM grammar_spec;');
    }

    // Seed orthography rules BEFORE corpus so corpus script validation uses the seeded rules.
    const insertOrthoReset = db.prepare(`INSERT INTO ortho_rules (phonemic_seq, script_seq, context_left, context_right, priority, direction, glyph_url)
      VALUES (?, ?, ?, ?, ?, ?, ?)`);
    const insertOrthoAdd = db.prepare(`INSERT INTO ortho_rules (phonemic_seq, script_seq, context_left, context_right, priority, direction, glyph_url)
      SELECT ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS
      (SELECT 1 FROM ortho_rules WHERE phonemic_seq = ? AND script_seq = ? AND context_left IS ? AND context_right IS ? AND priority = ? AND direction = ?)`);
    for (const rule of bundle.orthoRules) {
      if (reset) {
        insertOrthoReset.run(rule.phonemicSeq, rule.scriptSeq, rule.contextLeft ?? null, rule.contextRight ?? null, rule.priority, rule.direction, rule.glyphUrl ?? null);
      } else {
        insertOrthoAdd.run(
          rule.phonemicSeq, rule.scriptSeq, rule.contextLeft ?? null, rule.contextRight ?? null, rule.priority, rule.direction, rule.glyphUrl ?? null,
          rule.phonemicSeq, rule.scriptSeq, rule.contextLeft ?? null, rule.contextRight ?? null, rule.priority, rule.direction
        );
        if (rule.glyphUrl) {
          db.prepare(`UPDATE ortho_rules SET glyph_url = ? WHERE phonemic_seq = ? AND script_seq = ? AND context_left IS ? AND context_right IS ? AND priority = ? AND direction = ? AND glyph_url IS NULL`)
            .run(rule.glyphUrl, rule.phonemicSeq, rule.scriptSeq, rule.contextLeft ?? null, rule.contextRight ?? null, rule.priority, rule.direction);
        }
      }
    }

    const insertCypherReset = db.prepare(`INSERT INTO cypher_rules (rule_type, pattern, replacement, priority, enabled, notes)
      VALUES (?, ?, ?, ?, ?, ?)`);
    const insertCypherAdd = db.prepare(`INSERT INTO cypher_rules (rule_type, pattern, replacement, priority, enabled, notes)
      SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS
      (SELECT 1 FROM cypher_rules WHERE rule_type = ? AND pattern = ? AND replacement = ? AND priority = ? AND enabled = ? AND notes IS ?)`);
    for (const rule of bundle.cypherRules) {
      if (reset) {
        insertCypherReset.run(rule.ruleType, rule.pattern, rule.replacement, rule.priority, Number(rule.enabled ?? true), rule.notes ?? null);
      } else {
        insertCypherAdd.run(
          rule.ruleType, rule.pattern, rule.replacement, rule.priority, Number(rule.enabled ?? true), rule.notes ?? null,
          rule.ruleType, rule.pattern, rule.replacement, rule.priority, Number(rule.enabled ?? true), rule.notes ?? null
        );
      }
    }

    const insertLexReset = db.prepare(`INSERT INTO lexicon (gloss, phonemic, script_form, pos, is_override, source, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)`);
    const insertLexAddOverride = db.prepare(`INSERT INTO lexicon (gloss, phonemic, script_form, pos, is_override, source, notes)
      SELECT ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS
      (SELECT 1 FROM lexicon WHERE gloss = ? AND pos = ? AND is_override = 1)`);
    const insertLexAddBase = db.prepare(`INSERT INTO lexicon (gloss, phonemic, script_form, pos, is_override, source, notes)
      SELECT ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS
      (SELECT 1 FROM lexicon WHERE gloss = ? AND pos = ?)`);
    for (const entry of bundle.lexicon) {
      const isOverride = entry.isOverride ?? true;
      if (reset) {
        insertLexReset.run(
          entry.gloss,
          entry.phonemic,
          entry.scriptForm ?? null,
          entry.pos,
          Number(isOverride),
          entry.source ?? 'manual',
          entry.notes ?? null
        );
      } else if (isOverride) {
        insertLexAddOverride.run(
          entry.gloss,
          entry.phonemic,
          entry.scriptForm ?? null,
          entry.pos,
          1,
          entry.source ?? 'manual',
          entry.notes ?? null,
          entry.gloss,
          entry.pos
        );
      } else {
        insertLexAddBase.run(
          entry.gloss,
          entry.phonemic,
          entry.scriptForm ?? null,
          entry.pos,
          0,
          entry.source ?? 'cypher',
          entry.notes ?? null,
          entry.gloss,
          entry.pos
        );
      }
    }

    const findCorpus = db.prepare('SELECT 1 FROM corpus WHERE english = ? AND phonemic IS ? AND raw_script IS ?');
    for (const entry of bundle.corpus) {
      if (reset) {
        addCorpusEntry(entry, db);
      } else {
        const exists = findCorpus.get(entry.english, entry.phonemic ?? null, entry.rawScript ?? null);
        if (!exists) addCorpusEntry(entry, db);
      }
    }

    const existingGrammar = db.prepare('SELECT 1 FROM grammar_spec WHERE id = 1').get();
    if (reset || !existingGrammar) {
      saveGrammarSpec(bundle.grammar, db);
    }

    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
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

export function ensureBootstrappedDatabase(
  db: DatabaseSync = getDatabase(),
  seedDir: string = defaultSeedDir
): boolean {
  const countTable = (table: string) =>
    Number((db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count);
  const total =
    countTable('lexicon') +
    countTable('ortho_rules') +
    countTable('cypher_rules') +
    countTable('corpus') +
    countTable('grammar_spec');

  if (total === 0) {
    seedDatabase({ db, seedDir, reset: false });
    return true;
  }
  if (countTable('grammar_spec') === 0) {
    const grammarPath = resolve(seedDir, 'grammar.seed.json');
    if (existsSync(grammarPath)) {
      const grammar = GrammarSpecSchema.parse(readJsonFile(grammarPath));
      saveGrammarSpec(grammar, db);
    }
  }
  return false;
}

export function persistSeeds(options: { db?: DatabaseSync; seedDir?: string } = {}): {
  seedDir: string;
  files: string[];
  counts: { lexicon: number; orthoRules: number; cypherRules: number; corpus: number };
} {
  const db = options.db ?? getDatabase();
  const seedDir = options.seedDir ?? defaultSeedDir;
  mkdirSync(seedDir, { recursive: true });
  const bundle = exportDatabaseBundle(db, seedDir);

  const targets: [string, unknown][] = [
    ['lexicon.seed.json', bundle.lexicon],
    ['ortho_rules.seed.json', bundle.orthoRules],
    ['cypher_rules.seed.json', bundle.cypherRules],
    ['grammar.seed.json', bundle.grammar],
    ['corpus.seed.json', bundle.corpus]
  ];

  for (const [filename, payload] of targets) {
    writeJsonAtomic(resolve(seedDir, filename), payload);
  }

  return {
    seedDir,
    files: targets.map(([name]) => name),
    counts: {
      lexicon: bundle.lexicon.length,
      orthoRules: bundle.orthoRules.length,
      cypherRules: bundle.cypherRules.length,
      corpus: bundle.corpus.length
    }
  };
}

function diffMultiset(dbItems: unknown[], seedItems: unknown[]): DomainSyncStatus {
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

function diffGrammar(dbGrammar: GrammarSpec, seedGrammar: GrammarSpec): DomainSyncStatus {
  const inSync = JSON.stringify(dbGrammar) === JSON.stringify(seedGrammar);
  return {
    dbCount: 1,
    seedCount: 1,
    added: inSync ? 0 : 1,
    removed: inSync ? 0 : 1,
    inSync
  };
}

export function getSeedSyncStatus(options: { db?: DatabaseSync; seedDir?: string } = {}): SeedSyncStatus {
  const db = options.db ?? getDatabase();
  const seedDir = options.seedDir ?? defaultSeedDir;
  const dbBundle = exportDatabaseBundle(db, seedDir);
  const seedBundle = readSeedBundle(seedDir);

  const domains = {
    lexicon: diffMultiset(dbBundle.lexicon, seedBundle.lexicon),
    orthoRules: diffMultiset(dbBundle.orthoRules, seedBundle.orthoRules),
    cypherRules: diffMultiset(dbBundle.cypherRules, seedBundle.cypherRules),
    grammar: diffGrammar(dbBundle.grammar, seedBundle.grammar),
    corpus: diffMultiset(dbBundle.corpus, seedBundle.corpus)
  };

  const inSync = Object.values(domains).every(domain => domain.inSync);
  return { inSync, domains };
}
