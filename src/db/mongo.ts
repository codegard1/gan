import { MongoClient } from 'mongodb';
import type { GrammarSpec } from '../core/types.js';

export type MongoEntityCollection = 'lexicon' | 'ortho_rules' | 'cypher_rules' | 'corpus';
export type MongoDataCollection = MongoEntityCollection | 'grammar_spec';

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
  updatedAt?: string;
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
  allocateId(collection: MongoEntityCollection): Promise<number>;
  upsertDoc<T extends { _id: number | string }>(collection: MongoDataCollection, doc: T): Promise<void>;
  updateDoc<T extends { _id: number | string }>(collection: MongoEntityCollection, id: number, doc: T): Promise<boolean>;
  deleteDoc(collection: MongoEntityCollection, id: number): Promise<boolean>;
  replaceCollection<T extends { _id: number | string }>(name: MongoDataCollection, docs: T[]): Promise<{ upserted: number; removed: number }>;
  writeMeta(meta: MongoSyncMetaDoc): Promise<void>;
  touchSyncMeta(counts: MongoSyncMetaDoc['counts']): Promise<string>;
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

  async allocateId(collection: MongoEntityCollection): Promise<number> {
    const db = await this.getDb();
    const maxDoc = await db
      .collection<{ _id: number }>(collection)
      .find({}, { projection: { _id: 1 } })
      .sort({ _id: -1 })
      .limit(1)
      .next();
    const floor = typeof maxDoc?._id === 'number' ? maxDoc._id : 0;

    const counters = db.collection<{ _id: string; seq: number }>('counters');
    await counters.updateOne(
      { _id: collection },
      { $max: { seq: floor } },
      { upsert: true }
    );
    const updated = await counters.findOneAndUpdate(
      { _id: collection },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: 'after' }
    );
    return updated?.seq ?? floor + 1;
  }

  async upsertDoc<T extends { _id: number | string }>(collection: MongoDataCollection, doc: T): Promise<void> {
    const db = await this.getDb();
    await db.collection<T>(collection).replaceOne({ _id: doc._id } as any, doc, { upsert: true });
  }

  async updateDoc<T extends { _id: number | string }>(collection: MongoEntityCollection, id: number, doc: T): Promise<boolean> {
    const db = await this.getDb();
    const res = await db.collection<T>(collection).replaceOne({ _id: id } as any, doc, { upsert: false });
    return res.matchedCount > 0;
  }

  async deleteDoc(collection: MongoEntityCollection, id: number): Promise<boolean> {
    const db = await this.getDb();
    const res = await db.collection<{ _id: number }>(collection).deleteOne({ _id: id } as any);
    return (res.deletedCount ?? 0) > 0;
  }

  async replaceCollection<T extends { _id: number | string }>(name: MongoDataCollection, docs: T[]): Promise<{ upserted: number; removed: number }> {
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

  async touchSyncMeta(counts: MongoSyncMetaDoc['counts']): Promise<string> {
    const syncedAt = new Date().toISOString();
    await this.writeMeta({ _id: 'state', syncedAt, counts });
    return syncedAt;
  }

  async close(): Promise<void> {
    if (this.connected) {
      await this.client.close();
      this.connected = false;
    }
  }
}

export class InMemoryMongoDriver implements MongoStoreDriver {
  collections = new Map<string, any[]>();
  private counters = new Map<string, number>();
  meta: MongoSyncMetaDoc | null = null;

  async readSyncTimestamp(): Promise<string | null> {
    return this.meta?.syncedAt ?? null;
  }

  async readSnapshot(): Promise<MongoSnapshot> {
    return {
      lexicon: structuredClone(this.collections.get('lexicon') ?? []).sort((a: MongoLexiconDoc, b: MongoLexiconDoc) => a._id - b._id),
      orthoRules: structuredClone(this.collections.get('ortho_rules') ?? []).sort((a: MongoOrthoRuleDoc, b: MongoOrthoRuleDoc) => a.priority - b.priority || a._id - b._id),
      cypherRules: structuredClone(this.collections.get('cypher_rules') ?? []).sort((a: MongoCypherRuleDoc, b: MongoCypherRuleDoc) => a.priority - b.priority || a._id - b._id),
      grammar: structuredClone((this.collections.get('grammar_spec') ?? [])[0] ?? null),
      corpus: structuredClone(this.collections.get('corpus') ?? []).sort((a: MongoCorpusDoc, b: MongoCorpusDoc) => a._id - b._id),
      meta: this.meta ? structuredClone(this.meta) : null
    };
  }

  async allocateId(collection: MongoEntityCollection): Promise<number> {
    const docs = this.collections.get(collection) ?? [];
    let maxExisting = 0;
    for (const d of docs) {
      if (typeof d._id === 'number' && d._id > maxExisting) {
        maxExisting = d._id;
      }
    }
    const current = Math.max(this.counters.get(collection) ?? 0, maxExisting);
    const next = current + 1;
    this.counters.set(collection, next);
    return next;
  }

  async upsertDoc<T extends { _id: number | string }>(collection: MongoDataCollection, doc: T): Promise<void> {
    const docs = this.collections.get(collection) ?? [];
    const idx = docs.findIndex(d => String(d._id) === String(doc._id));
    if (idx === -1) {
      docs.push(structuredClone(doc));
    } else {
      docs[idx] = structuredClone(doc);
    }
    this.collections.set(collection, docs);
  }

  async updateDoc<T extends { _id: number | string }>(collection: MongoEntityCollection, id: number, doc: T): Promise<boolean> {
    const docs = this.collections.get(collection) ?? [];
    const idx = docs.findIndex(d => String(d._id) === String(id));
    if (idx === -1) return false;
    docs[idx] = structuredClone(doc);
    this.collections.set(collection, docs);
    return true;
  }

  async deleteDoc(collection: MongoEntityCollection, id: number): Promise<boolean> {
    const docs = this.collections.get(collection) ?? [];
    const idx = docs.findIndex(d => String(d._id) === String(id));
    if (idx === -1) return false;
    docs.splice(idx, 1);
    this.collections.set(collection, docs);
    return true;
  }

  async replaceCollection<T extends { _id: number | string }>(name: MongoDataCollection, docs: T[]): Promise<{ upserted: number; removed: number }> {
    const prev = this.collections.get(name) ?? [];
    const nextIds = new Set(docs.map(d => String(d._id)));
    const removed = prev.filter(p => !nextIds.has(String(p._id))).length;
    this.collections.set(name, docs.map(d => structuredClone(d)));
    return { upserted: docs.length, removed };
  }

  async writeMeta(meta: MongoSyncMetaDoc): Promise<void> {
    this.meta = structuredClone(meta);
  }

  async touchSyncMeta(counts: MongoSyncMetaDoc['counts']): Promise<string> {
    const syncedAt = new Date().toISOString();
    await this.writeMeta({ _id: 'state', syncedAt, counts });
    return syncedAt;
  }

  async close(): Promise<void> {}
}

export function createMongoDriver(uri: string, dbName = DEFAULT_DB_NAME): MongoStoreDriver {
  if (!uri) {
    throw new Error('MONGODB_URI is required to connect to MongoDB');
  }
  return new RealMongoDriver(uri, dbName);
}
