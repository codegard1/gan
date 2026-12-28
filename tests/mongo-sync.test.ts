import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../src/db/client.js';
import { seedDatabase } from '../src/core/seeds.js';
import { deleteLexiconEntry } from '../src/core/lexicon.js';
import type { MongoSnapshot, MongoStoreDriver, MongoSyncMetaDoc } from '../src/db/mongo.js';
import { syncSqliteToMongo } from '../src/sync/mongo-sync.js';
import { evaluateAuth } from '../src/auth/netlify.js';
import { createWebServer } from '../src/web/server.js';

class InMemoryMongoDriver implements MongoStoreDriver {
  collections = new Map<string, any[]>();
  meta: MongoSyncMetaDoc | null = null;

  async readSyncTimestamp(): Promise<string | null> {
    return this.meta?.syncedAt ?? null;
  }

  async readSnapshot(): Promise<MongoSnapshot> {
    return {
      lexicon: [...(this.collections.get('lexicon') ?? [])],
      orthoRules: [...(this.collections.get('ortho_rules') ?? [])],
      cypherRules: [...(this.collections.get('cypher_rules') ?? [])],
      grammar: (this.collections.get('grammar_spec') ?? [])[0] ?? null,
      corpus: [...(this.collections.get('corpus') ?? [])],
      meta: this.meta
    };
  }

  async replaceCollection<T extends { _id: number | string }>(name: string, docs: T[]) {
    const prev = this.collections.get(name) ?? [];
    const nextIds = new Set(docs.map(d => String(d._id)));
    const removed = prev.filter(p => !nextIds.has(String(p._id))).length;
    this.collections.set(name, docs.map(d => structuredClone(d)));
    return { upserted: docs.length, removed };
  }

  async writeMeta(meta: MongoSyncMetaDoc): Promise<void> {
    this.meta = structuredClone(meta);
  }

  async close(): Promise<void> {}
}

async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Expected TCP address');
  return `http://127.0.0.1:${addr.port}`;
}

describe('MongoDB sync, read-only public mode, and Netlify Identity auth', () => {
  let db: DatabaseSync;
  let driver: InMemoryMongoDriver;
  let server: Server | undefined;

  beforeEach(() => {
    db = openDatabase(':memory:');
    seedDatabase({ db, reset: true });
    driver = new InMemoryMongoDriver();
  });

  afterEach(async () => {
    if (server) {
      await new Promise<void>(resolve => server!.close(() => resolve()));
      server = undefined;
    }
    db.close();
  });

  it('syncs SQLite -> MongoDB with dry-run support and prunes removed rows', async () => {
    const initialCount = Number(
      (db.prepare('SELECT COUNT(*) AS count FROM lexicon').get() as { count: number }).count
    );
    const dry = await syncSqliteToMongo({ db, mongoDbName: 'test_db', dryRun: true, driver });
    expect(dry.dryRun).toBe(true);
    expect(dry.domains.lexicon.added).toBe(initialCount);
    expect(await driver.readSyncTimestamp()).toBeNull();

    const real = await syncSqliteToMongo({ db, mongoDbName: 'test_db', dryRun: false, driver });
    expect(real.domains.lexicon.sqliteCount).toBe(initialCount);
    expect(await driver.readSyncTimestamp()).toBeTruthy();

    // Remove one lexicon row locally and verify sync prunes it in Mongo
    const dog = db.prepare("SELECT id FROM lexicon WHERE gloss = 'dog'").get() as { id: number };
    deleteLexiconEntry(dog.id, db);
    const prune = await syncSqliteToMongo({ db, mongoDbName: 'test_db', dryRun: false, driver });
    expect(prune.domains.lexicon.removed).toBe(1);
    expect((await driver.readSnapshot()).lexicon).toHaveLength(initialCount - 1);
  });

  it('serves reads & live translation from MongoDB in read-only mode and blocks mutations with 403', async () => {
    await syncSqliteToMongo({ db, mongoDbName: 'test_db', dryRun: false, driver });

    server = createWebServer({ backend: 'mongodb', mongoDriver: driver, readOnly: true });
    const base = await listen(server);

    const meta = await (await fetch(`${base}/api/meta`)).json();
    expect(meta.backend).toBe('mongodb');
    expect(meta.readOnly).toBe(true);

    const live = await (await fetch(`${base}/api/translate/live`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Do you want the red ball?', mood: 'auto' })
    })).json();
    expect(live.surface).toBe('Mot ae eb se kerr rab?');

    const writeAttempt = await fetch(`${base}/api/lexicon`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gloss: 'sky', phonemic: 'kela', pos: 'noun' })
    });
    expect(writeAttempt.status).toBe(403);
  });

  it('verifies Netlify Identity JWTs cleanly', async () => {
    const headers = new Headers({ Authorization: 'Bearer fake-netlify-jwt' });
    const auth = await evaluateAuth(headers, {
      configuredToken: 'admin-secret',
      netlifySiteUrl: 'https://gan.netlify.app',
      verifyJwt: async (jwt, siteUrl) => {
        if (jwt === 'fake-netlify-jwt' && siteUrl === 'https://gan.netlify.app') {
          return { email: 'chris@example.com', roles: ['editor'], provider: 'netlify-identity' };
        }
        return null;
      }
    });
    expect(auth.authenticated).toBe(true);
    expect(auth.user).toEqual({
      email: 'chris@example.com',
      roles: ['editor'],
      provider: 'netlify-identity'
    });
  });
});
