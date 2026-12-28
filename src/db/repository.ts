import type { DatabaseSync } from 'node:sqlite';
import { getDatabase, openDatabase } from './client.js';
import { createMongoDriver, resolveMongoConfig, type MongoStoreDriver } from './mongo.js';

export type BackendKind = 'sqlite' | 'mongodb';

export type RepositoryContext = {
  backend: BackendKind;
  readOnly: boolean;
  db: DatabaseSync;
  syncedAt: string | null;
};

export function detectBackendKind(): BackendKind {
  const explicit = (process.env.DATA_BACKEND ?? '').trim().toLowerCase();
  if (explicit === 'mongodb') return 'mongodb';
  if (explicit === 'sqlite') return 'sqlite';
  if (process.env.MONGODB_URI && process.env.NODE_ENV === 'production' && process.env.NETLIFY === 'true') {
    return 'mongodb';
  }
  return 'sqlite';
}

const DEFAULT_CACHE_TTL_MS = 15_000;

function hydrateInMemoryFromMongo(snapshot: Awaited<ReturnType<MongoStoreDriver['readSnapshot']>>): DatabaseSync {
  const db = openDatabase(':memory:');
  db.exec('BEGIN');
  try {
    const insLex = db.prepare(`INSERT INTO lexicon (id, gloss, phonemic, script_form, pos, is_override, source, notes, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const row of snapshot.lexicon) {
      insLex.run(row._id, row.gloss, row.phonemic, row.scriptForm ?? null, row.pos, Number(row.isOverride), row.source, row.notes ?? null, row.updatedAt);
    }

    const insOrtho = db.prepare(`INSERT INTO ortho_rules (id, phonemic_seq, script_seq, context_left, context_right, priority, direction, glyph_url)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const row of snapshot.orthoRules) {
      insOrtho.run(row._id, row.phonemicSeq, row.scriptSeq, row.contextLeft ?? null, row.contextRight ?? null, row.priority, row.direction, row.glyphUrl ?? null);
    }

    const insCypher = db.prepare(`INSERT INTO cypher_rules (id, rule_type, pattern, replacement, priority, enabled, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)`);
    for (const row of snapshot.cypherRules) {
      insCypher.run(row._id, row.ruleType, row.pattern, row.replacement, row.priority, Number(row.enabled), row.notes ?? null);
    }

    if (snapshot.grammar) {
      db.prepare(`INSERT INTO grammar_spec (id, spec_json, updated_at) VALUES (1, ?, ?)`).run(
        JSON.stringify(snapshot.grammar.spec),
        snapshot.grammar.updatedAt
      );
    }

    const insCorpus = db.prepare(`INSERT INTO corpus (id, raw_script, phonemic, interlinear_gloss, english, needs_review, review_reason, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const row of snapshot.corpus) {
      insCorpus.run(row._id, row.rawScript ?? null, row.phonemic ?? null, row.interlinearGloss ?? null, row.english, Number(row.needsReview), row.reviewReason ?? null, row.createdAt);
    }

    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    db.close();
    throw error;
  }
  return db;
}

export class MongoReadReplicaCache {
  private cachedDb: DatabaseSync | null = null;
  private cachedSyncedAt: string | null = null;
  private checkedAt = 0;

  constructor(
    private readonly driver: MongoStoreDriver,
    private readonly ttlMs = DEFAULT_CACHE_TTL_MS
  ) {}

  async getDb(): Promise<{ db: DatabaseSync; syncedAt: string | null }> {
    const now = Date.now();
    if (this.cachedDb && now - this.checkedAt < this.ttlMs) {
      return { db: this.cachedDb, syncedAt: this.cachedSyncedAt };
    }

    const remoteSyncedAt = await this.driver.readSyncTimestamp();
    this.checkedAt = now;
    if (this.cachedDb && remoteSyncedAt && remoteSyncedAt === this.cachedSyncedAt) {
      return { db: this.cachedDb, syncedAt: this.cachedSyncedAt };
    }

    const snapshot = await this.driver.readSnapshot();
    const nextDb = hydrateInMemoryFromMongo(snapshot);
    const oldDb = this.cachedDb;
    this.cachedDb = nextDb;
    this.cachedSyncedAt = snapshot.meta?.syncedAt ?? remoteSyncedAt ?? null;
    if (oldDb) {
      try { oldDb.close(); } catch { /* ignore */ }
    }
    return { db: nextDb, syncedAt: this.cachedSyncedAt };
  }

  invalidate(): void {
    this.checkedAt = 0;
  }

  async close(): Promise<void> {
    if (this.cachedDb) {
      try { this.cachedDb.close(); } catch { /* ignore */ }
      this.cachedDb = null;
    }
    await this.driver.close();
  }
}

let globalMongoCache: MongoReadReplicaCache | null = null;

function getGlobalMongoCache(): MongoReadReplicaCache {
  if (!globalMongoCache) {
    const { uri, dbName } = resolveMongoConfig();
    const driver = createMongoDriver(uri, dbName);
    globalMongoCache = new MongoReadReplicaCache(driver);
  }
  return globalMongoCache;
}

export async function getRepositoryContext(options: {
  backend?: BackendKind;
  db?: DatabaseSync;
  mongoDriver?: MongoStoreDriver;
  readOnly?: boolean;
} = {}): Promise<RepositoryContext> {
  const backend = options.backend ?? (options.mongoDriver ? 'mongodb' : detectBackendKind());
  if (backend === 'mongodb') {
    if (options.mongoDriver) {
      const snap = await options.mongoDriver.readSnapshot();
      return {
        backend: 'mongodb',
        readOnly: options.readOnly ?? true,
        db: hydrateInMemoryFromMongo(snap),
        syncedAt: snap.meta?.syncedAt ?? null
      };
    }
    const { db, syncedAt } = await getGlobalMongoCache().getDb();
    return {
      backend: 'mongodb',
      readOnly: options.readOnly ?? true,
      db,
      syncedAt
    };
  }
  return {
    backend: 'sqlite',
    readOnly: options.readOnly ?? false,
    db: options.db ?? getDatabase(),
    syncedAt: null
  };
}
