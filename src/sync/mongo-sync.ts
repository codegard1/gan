import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { listCorpusEntries } from '../core/corpus.js';
import { listCypherRules } from '../core/cypher.js';
import { defaultGrammarSpec, getGrammarSpec } from '../core/grammar.js';
import { listLexiconEntries } from '../core/lexicon.js';
import { listOrthoRules } from '../core/orthography.js';
import {
  defaultSeedDir,
  diffGrammar,
  diffMultiset,
  exportStoreBundle,
  readSeedBundle,
  seedStore,
  writeSeedBundle,
  type SeedBundle
} from '../core/seeds.js';
import { createStore } from '../core/store.js';
import {
  createMongoDriver,
  resolveMongoConfig,
  type MongoCorpusDoc,
  type MongoCypherRuleDoc,
  type MongoGrammarDoc,
  type MongoLexiconDoc,
  type MongoOrthoRuleDoc,
  type MongoStoreDriver,
  type MongoSyncMetaDoc
} from '../db/mongo.js';
import { hydrateStoreFromMongo } from '../db/repository.js';

export type MongoSyncReport = {
  direction: 'import' | 'export';
  dryRun: boolean;
  dbName: string;
  seedDir: string;
  syncedAt: string;
  domains: {
    lexicon: { sourceCount: number; targetCount: number; added: number; updated: number; removed: number };
    orthoRules: { sourceCount: number; targetCount: number; added: number; updated: number; removed: number };
    cypherRules: { sourceCount: number; targetCount: number; added: number; updated: number; removed: number };
    grammar: { sourceCount: number; targetCount: number; changed: boolean };
    corpus: { sourceCount: number; targetCount: number; added: number; updated: number; removed: number };
  };
};

function diffById<T extends { _id: number | string }>(source: T[], target: T[]) {
  const targetMap = new Map<string, string>();
  for (const doc of target) {
    targetMap.set(String(doc._id), JSON.stringify(doc));
  }
  let added = 0;
  let updated = 0;
  const sourceIds = new Set<string>();
  for (const doc of source) {
    const key = String(doc._id);
    sourceIds.add(key);
    const prev = targetMap.get(key);
    if (prev === undefined) added += 1;
    else if (prev !== JSON.stringify(doc)) updated += 1;
  }
  let removed = 0;
  for (const doc of target) {
    if (!sourceIds.has(String(doc._id))) removed += 1;
  }
  return { sourceCount: source.length, targetCount: target.length, added, updated, removed };
}

export async function importSeedsToMongo(options: {
  seedDir?: string;
  mongoUri?: string;
  mongoDbName?: string;
  dryRun?: boolean;
  driver?: MongoStoreDriver;
} = {}): Promise<MongoSyncReport> {
  const seedDir = options.seedDir ?? defaultSeedDir;
  const dryRun = options.dryRun ?? false;
  const cfg = resolveMongoConfig({ uri: options.mongoUri, dbName: options.mongoDbName });
  const ownsDriver = !options.driver;
  const driver = options.driver ?? createMongoDriver(cfg.uri, cfg.dbName);

  try {
    const bundle = readSeedBundle(seedDir);
    const store = createStore();
    seedStore({ store, bundle, reset: true });
    const now = new Date().toISOString();

    const lexiconDocs: MongoLexiconDoc[] = listLexiconEntries({ sortBy: 'id' }, store).map(e => ({
      _id: e.id,
      gloss: e.gloss,
      phonemic: e.phonemic,
      scriptForm: e.scriptForm,
      pos: e.pos,
      isOverride: e.isOverride,
      source: e.source,
      notes: e.notes,
      updatedAt: e.updatedAt
    }));

    const orthoDocs: MongoOrthoRuleDoc[] = listOrthoRules(store).map(r => ({
      _id: r.id,
      phonemicSeq: r.phonemicSeq,
      scriptSeq: r.scriptSeq,
      contextLeft: r.contextLeft ?? null,
      contextRight: r.contextRight ?? null,
      priority: r.priority,
      direction: r.direction,
      glyphUrl: r.glyphUrl ?? null
    }));

    const cypherDocs: MongoCypherRuleDoc[] = listCypherRules(store).map(r => ({
      _id: r.id,
      ruleType: r.ruleType,
      pattern: r.pattern,
      replacement: r.replacement,
      priority: r.priority,
      enabled: r.enabled,
      notes: r.notes ?? null
    }));

    const grammarSpec = getGrammarSpec(store);
    const grammarDoc: MongoGrammarDoc = {
      _id: 1,
      spec: grammarSpec,
      updatedAt: now
    };

    const corpusDocs: MongoCorpusDoc[] = listCorpusEntries(store).map(c => ({
      _id: c.id,
      english: c.english,
      phonemic: c.phonemic,
      rawScript: c.rawScript,
      interlinearGloss: c.interlinearGloss,
      needsReview: c.needsReview,
      reviewReason: c.reviewReason,
      createdAt: c.createdAt
    }));

    const current = await driver.readSnapshot();
    const lexiconDiff = diffById(lexiconDocs, current.lexicon);
    const orthoDiff = diffById(orthoDocs, current.orthoRules);
    const cypherDiff = diffById(cypherDocs, current.cypherRules);
    const corpusDiff = diffById(corpusDocs, current.corpus);
    const grammarChanged = JSON.stringify(current.grammar?.spec ?? null) !== JSON.stringify(grammarSpec);

    const syncedAt = new Date().toISOString();

    if (!dryRun) {
      await Promise.all([
        driver.replaceCollection('lexicon', lexiconDocs),
        driver.replaceCollection('ortho_rules', orthoDocs),
        driver.replaceCollection('cypher_rules', cypherDocs),
        driver.replaceCollection('grammar_spec', [grammarDoc]),
        driver.replaceCollection('corpus', corpusDocs)
      ]);
      const meta: MongoSyncMetaDoc = {
        _id: 'state',
        syncedAt,
        counts: {
          lexicon: lexiconDocs.length,
          orthoRules: orthoDocs.length,
          cypherRules: cypherDocs.length,
          grammar: 1,
          corpus: corpusDocs.length
        }
      };
      await driver.writeMeta(meta);
    }

    return {
      direction: 'import',
      dryRun,
      dbName: cfg.dbName,
      seedDir,
      syncedAt,
      domains: {
        lexicon: lexiconDiff,
        orthoRules: orthoDiff,
        cypherRules: cypherDiff,
        grammar: { sourceCount: 1, targetCount: current.grammar ? 1 : 0, changed: grammarChanged },
        corpus: corpusDiff
      }
    };
  } finally {
    if (ownsDriver) {
      await driver.close();
    }
  }
}

function tryReadExistingSeedBundle(seedDir: string): SeedBundle {
  const hasAny = [
    'lexicon.seed.json',
    'ortho_rules.seed.json',
    'cypher_rules.seed.json',
    'grammar.seed.json',
    'corpus.seed.json'
  ].some(name => existsSync(resolve(seedDir, name)));
  if (!hasAny) {
    return {
      lexicon: [],
      orthoRules: [],
      cypherRules: [],
      grammar: defaultGrammarSpec,
      corpus: []
    };
  }
  return readSeedBundle(seedDir);
}

export async function exportMongoToSeeds(options: {
  seedDir?: string;
  mongoUri?: string;
  mongoDbName?: string;
  dryRun?: boolean;
  driver?: MongoStoreDriver;
} = {}): Promise<MongoSyncReport> {
  const seedDir = options.seedDir ?? defaultSeedDir;
  const dryRun = options.dryRun ?? false;
  const cfg = resolveMongoConfig({ uri: options.mongoUri, dbName: options.mongoDbName });
  const ownsDriver = !options.driver;
  const driver = options.driver ?? createMongoDriver(cfg.uri, cfg.dbName);

  try {
    const snapshot = await driver.readSnapshot();
    const store = hydrateStoreFromMongo(snapshot);
    const mongoBundle = exportStoreBundle(store);
    const localBundle = tryReadExistingSeedBundle(seedDir);

    const lexDiff = diffMultiset(mongoBundle.lexicon, localBundle.lexicon);
    const orthoDiff = diffMultiset(mongoBundle.orthoRules, localBundle.orthoRules);
    const cypherDiff = diffMultiset(mongoBundle.cypherRules, localBundle.cypherRules);
    const grammarDiff = diffGrammar(mongoBundle.grammar, localBundle.grammar);
    const corpusDiff = diffMultiset(mongoBundle.corpus, localBundle.corpus);

    if (!dryRun) {
      writeSeedBundle(mongoBundle, seedDir);
    }

    return {
      direction: 'export',
      dryRun,
      dbName: cfg.dbName,
      seedDir,
      syncedAt: snapshot.meta?.syncedAt ?? new Date().toISOString(),
      domains: {
        lexicon: { sourceCount: lexDiff.dbCount, targetCount: lexDiff.seedCount, added: lexDiff.added, updated: 0, removed: lexDiff.removed },
        orthoRules: { sourceCount: orthoDiff.dbCount, targetCount: orthoDiff.seedCount, added: orthoDiff.added, updated: 0, removed: orthoDiff.removed },
        cypherRules: { sourceCount: cypherDiff.dbCount, targetCount: cypherDiff.seedCount, added: cypherDiff.added, updated: 0, removed: cypherDiff.removed },
        grammar: { sourceCount: 1, targetCount: 1, changed: !grammarDiff.inSync },
        corpus: { sourceCount: corpusDiff.dbCount, targetCount: corpusDiff.seedCount, added: corpusDiff.added, updated: 0, removed: corpusDiff.removed }
      }
    };
  } finally {
    if (ownsDriver) {
      await driver.close();
    }
  }
}
