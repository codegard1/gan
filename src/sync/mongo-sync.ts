import type { DatabaseSync } from 'node:sqlite';
import { getDatabase } from '../db/client.js';
import { listCorpusEntries } from '../core/corpus.js';
import { listCypherRules } from '../core/cypher.js';
import { getGrammarSpec } from '../core/grammar.js';
import { listLexiconEntries } from '../core/lexicon.js';
import { listOrthoRules } from '../core/orthography.js';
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

export type MongoSyncReport = {
  dryRun: boolean;
  dbName: string;
  syncedAt: string;
  domains: {
    lexicon: { sqliteCount: number; mongoCount: number; added: number; updated: number; removed: number };
    orthoRules: { sqliteCount: number; mongoCount: number; added: number; updated: number; removed: number };
    cypherRules: { sqliteCount: number; mongoCount: number; added: number; updated: number; removed: number };
    grammar: { sqliteCount: number; mongoCount: number; changed: boolean };
    corpus: { sqliteCount: number; mongoCount: number; added: number; updated: number; removed: number };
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
  return { sqliteCount: source.length, mongoCount: target.length, added, updated, removed };
}

export async function syncSqliteToMongo(options: {
  db?: DatabaseSync;
  mongoUri?: string;
  mongoDbName?: string;
  dryRun?: boolean;
  driver?: MongoStoreDriver;
} = {}): Promise<MongoSyncReport> {
  const db = options.db ?? getDatabase();
  const dryRun = options.dryRun ?? false;
  const cfg = resolveMongoConfig({ uri: options.mongoUri, dbName: options.mongoDbName });
  const ownsDriver = !options.driver;
  const driver = options.driver ?? createMongoDriver(cfg.uri, cfg.dbName);

  try {
    const lexiconDocs: MongoLexiconDoc[] = listLexiconEntries({}, db).map(e => ({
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

    const orthoDocs: MongoOrthoRuleDoc[] = listOrthoRules(db).map(r => ({
      _id: r.id,
      phonemicSeq: r.phonemicSeq,
      scriptSeq: r.scriptSeq,
      contextLeft: r.contextLeft ?? null,
      contextRight: r.contextRight ?? null,
      priority: r.priority,
      direction: r.direction,
      glyphUrl: r.glyphUrl ?? null
    }));

    const cypherDocs: MongoCypherRuleDoc[] = listCypherRules(db).map(r => ({
      _id: r.id,
      ruleType: r.ruleType,
      pattern: r.pattern,
      replacement: r.replacement,
      priority: r.priority,
      enabled: r.enabled,
      notes: r.notes ?? null
    }));

    const grammarSpec = getGrammarSpec(db);
    const grammarDoc: MongoGrammarDoc = {
      _id: 1,
      spec: grammarSpec,
      updatedAt: new Date().toISOString()
    };

    const corpusDocs: MongoCorpusDoc[] = listCorpusEntries(db).map(c => ({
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
      dryRun,
      dbName: cfg.dbName,
      syncedAt,
      domains: {
        lexicon: lexiconDiff,
        orthoRules: orthoDiff,
        cypherRules: cypherDiff,
        grammar: { sqliteCount: 1, mongoCount: current.grammar ? 1 : 0, changed: grammarChanged },
        corpus: corpusDiff
      }
    };
  } finally {
    if (ownsDriver) {
      await driver.close();
    }
  }
}
