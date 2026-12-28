import { MongoClient } from 'mongodb';
import type { GrammarSpec } from '../core/types.js';

export type MongoLexiconDoc = {
  _id: number;
  gloss: string;
  phonemic: string;
  scriptForm: string | null;
  pos: string;
  isOverride: boolean;
  source: string;
  notes: string | null;
  updatedAt: string;
};

export type MongoOrthoRuleDoc = {
  _id: number;
  phonemicSeq: string;
  scriptSeq: string;
  contextLeft: string | null;
  contextRight: string | null;
  priority: number;
  direction: 'encode' | 'decode' | 'both';
  glyphUrl: string | null;
};

export type MongoCypherRuleDoc = {
  _id: number;
  ruleType: 'char_map' | 'prefix' | 'suffix' | 'sound_change';
  pattern: string;
  replacement: string;
  priority: number;
  enabled: boolean;
  notes: string | null;
};

export type MongoGrammarDoc = {
  _id: 1;
  spec: GrammarSpec;
  updatedAt: string;
};

export type MongoCorpusDoc = {
  _id: number;
  english: string;
  phonemic: string | null;
  rawScript: string | null;
  interlinearGloss: string | null;
  needsReview: boolean;
  reviewReason: string | null;
  createdAt: string;
};

export type MongoSyncMetaDoc = {
  _id: 'state';
  syncedAt: string;
  counts: {
    lexicon: number;
    orthoRules: number;
    cypherRules: number;
    grammar: number;
    corpus: number;
  };
};

export type MongoSnapshot = {
  lexicon: MongoLexiconDoc[];
  orthoRules: MongoOrthoRuleDoc[];
  cypherRules: MongoCypherRuleDoc[];
  grammar: MongoGrammarDoc | null;
  corpus: MongoCorpusDoc[];
  meta: MongoSyncMetaDoc | null;
};

export interface MongoStoreDriver {
  readSnapshot(): Promise<MongoSnapshot>;
  readSyncTimestamp(): Promise<string | null>;
  replaceCollection<T extends { _id: number | string }>(name: string, docs: T[]): Promise<{ upserted: number; removed: number }>;
  writeMeta(meta: MongoSyncMetaDoc): Promise<void>;
  close(): Promise<void>;
}

const DEFAULT_DB_NAME = 'conlang_workbench';

export function resolveMongoConfig(overrides: { uri?: string; dbName?: string } = {}): { uri: string; dbName: string } {
  const uri = (overrides.uri ?? process.env.MONGODB_URI ?? '').trim();
  const dbName = (overrides.dbName ?? process.env.MONGODB_DB ?? DEFAULT_DB_NAME).trim() || DEFAULT_DB_NAME;
  return { uri, dbName };
}

class RealMongoDriver implements MongoStoreDriver {
  private client: MongoClient;
  private dbName: string;
  private connected = false;

  constructor(uri: string, dbName: string) {
    this.client = new MongoClient(uri);
    this.dbName = dbName;
  }

  private async getDb() {
    if (!this.connected) {
      await this.client.connect();
      this.connected = true;
    }
    return this.client.db(this.dbName);
  }

  async readSyncTimestamp(): Promise<string | null> {
    const db = await this.getDb();
    const meta = await db.collection<MongoSyncMetaDoc>('sync_meta').findOne({ _id: 'state' });
    return meta?.syncedAt ?? null;
  }

  async readSnapshot(): Promise<MongoSnapshot> {
    const db = await this.getDb();
    const [lexicon, orthoRules, cypherRules, grammar, corpus, meta] = await Promise.all([
      db.collection<MongoLexiconDoc>('lexicon').find().sort({ _id: 1 }).toArray(),
      db.collection<MongoOrthoRuleDoc>('ortho_rules').find().sort({ priority: 1, _id: 1 }).toArray(),
      db.collection<MongoCypherRuleDoc>('cypher_rules').find().sort({ priority: 1, _id: 1 }).toArray(),
      db.collection<MongoGrammarDoc>('grammar_spec').findOne({ _id: 1 }),
      db.collection<MongoCorpusDoc>('corpus').find().sort({ _id: 1 }).toArray(),
      db.collection<MongoSyncMetaDoc>('sync_meta').findOne({ _id: 'state' })
    ]);
    return { lexicon, orthoRules, cypherRules, grammar: grammar ?? null, corpus, meta: meta ?? null };
  }

  async replaceCollection<T extends { _id: number | string }>(name: string, docs: T[]): Promise<{ upserted: number; removed: number }> {
    const db = await this.getDb();
    const col = db.collection<T>(name);
    const keepIds = docs.map(d => d._id);

    if (docs.length > 0) {
      const ops = docs.map(doc => ({
        replaceOne: {
          filter: { _id: doc._id } as any,
          replacement: doc,
          upsert: true
        }
      }));
      await col.bulkWrite(ops, { ordered: false });
    }

    const deleteFilter = keepIds.length > 0 ? { _id: { $nin: keepIds } } : {};
    const deleted = await col.deleteMany(deleteFilter as any);

    if (name === 'lexicon') {
      await col.createIndex({ gloss: 1 });
      await col.createIndex({ pos: 1 });
    }
    if (name === 'ortho_rules' || name === 'cypher_rules') {
      await col.createIndex({ priority: 1 });
    }

    return { upserted: docs.length, removed: deleted.deletedCount ?? 0 };
  }

  async writeMeta(meta: MongoSyncMetaDoc): Promise<void> {
    const db = await this.getDb();
    await db.collection<MongoSyncMetaDoc>('sync_meta').replaceOne({ _id: 'state' }, meta, { upsert: true });
  }

  async close(): Promise<void> {
    if (this.connected) {
      await this.client.close();
      this.connected = false;
    }
  }
}

export function createMongoDriver(uri: string, dbName = DEFAULT_DB_NAME): MongoStoreDriver {
  if (!uri) {
    throw new Error('MONGODB_URI is required to connect to MongoDB');
  }
  return new RealMongoDriver(uri, dbName);
}
