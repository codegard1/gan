import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { evaluateAuth } from '../src/auth/netlify.js';
import { InMemoryMongoDriver } from '../src/db/mongo.js';
import { getRepository } from '../src/db/repository.js';
import { handleApiRequest, type ApiServiceOptions } from '../src/server/api-service.js';
import { exportMongoToSeeds, importSeedsToMongo } from '../src/sync/mongo-sync.js';

function writeTempSeeds(dir: string): void {
  writeFileSync(
    join(dir, 'lexicon.seed.json'),
    JSON.stringify([{ gloss: 'sun', phonemic: 'suna', pos: 'noun' }], null, 2) + '\n'
  );
  writeFileSync(
    join(dir, 'ortho_rules.seed.json'),
    JSON.stringify([
      { phonemicSeq: 'a', scriptSeq: 'α', priority: 100, direction: 'both' },
      { phonemicSeq: 'u', scriptSeq: 'υ', priority: 100, direction: 'both' }
    ], null, 2) + '\n'
  );
  writeFileSync(join(dir, 'cypher_rules.seed.json'), '[]\n');
  writeFileSync(
    join(dir, 'grammar.seed.json'),
    JSON.stringify({ wordOrder: ['subject', 'verb', 'object'], affixSlots: ['prefix', 'stem', 'suffix'], agreementRules: [] }, null, 2) + '\n'
  );
  writeFileSync(
    join(dir, 'corpus.seed.json'),
    JSON.stringify([{ english: 'sun', phonemic: 'suna', interlinearGloss: 'sun' }], null, 2) + '\n'
  );
}

function createTestServer(options: ApiServiceOptions): Server {
  const repository = getRepository({
    repository: options.repository,
    backend: options.backend,
    store: options.store,
    mongoDriver: options.mongoDriver,
    seedDir: options.seedDir
  });
  const boundOptions: ApiServiceOptions = { ...options, repository };

  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const raw = Buffer.concat(chunks).toString('utf8').trim();
    const result = await handleApiRequest(
      {
        method: req.method ?? 'GET',
        url,
        headers: {
          get(name: string): string | null {
            const val = req.headers[name.toLowerCase()];
            if (typeof val === 'string') return val;
            if (Array.isArray(val)) return val[0] ?? null;
            return null;
          }
        },
        readJson: async () => (raw ? JSON.parse(raw) : {})
      },
      boundOptions
    );
    res.writeHead(result.status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(result.body));
  });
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

async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => server.close(err => (err ? reject(err) : resolve())));
}

describe('web API service (seed fallback + MongoDB + Netlify Identity auth)', () => {
  let seedDir: string;
  let server: Server | undefined;

  beforeEach(() => {
    seedDir = mkdtempSync(join(tmpdir(), 'conlang-web-'));
    writeTempSeeds(seedDir);
  });

  afterEach(async () => {
    if (server) {
      await closeServer(server);
      server = undefined;
    }
    rmSync(seedDir, { recursive: true, force: true });
  });

  it('supports seed fallback mode with /api/bootstrap and full CRUD across all 5 domains', async () => {
    server = createTestServer({ seedDir, authRequired: false });
    const base = await listen(server);

    const boot = await (await fetch(`${base}/api/bootstrap`)).json();
    expect(boot.meta).toMatchObject({ backend: 'seed', readOnly: false, authRequired: false });
    expect(boot.lexicon).toHaveLength(1);
    expect(boot.lexicon[0].computedScript).toBe('sυnα');
    expect(boot.orthoRules).toHaveLength(2);
    expect(boot.corpus).toHaveLength(1);

    // Lexicon CRUD
    const lexCreate = await fetch(`${base}/api/lexicon`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gloss: 'star', phonemic: 'tala', pos: 'noun' })
    });
    expect(lexCreate.status).toBe(201);
    const { id: lexId } = await lexCreate.json();

    const lexList = await (await fetch(`${base}/api/lexicon?search=star`)).json();
    expect(lexList).toHaveLength(1);
    expect(lexList[0].computedScript).toBe('tαlα');

    expect((await fetch(`${base}/api/lexicon/${lexId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gloss: 'star', phonemic: 'tula', pos: 'noun' })
    })).status).toBe(200);

    // Ortho CRUD & validation
    expect((await fetch(`${base}/api/ortho-rules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phonemicSeq: 'x', scriptSeq: 'χ', contextLeft: '[invalid' })
    })).status).toBe(400);

    expect((await fetch(`${base}/api/ortho-rules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phonemicSeq: 't', scriptSeq: 'τ', priority: 100, direction: 'both' })
    })).status).toBe(201);

    // Cypher CRUD + preview
    expect((await fetch(`${base}/api/cypher-rules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ruleType: 'sound_change', pattern: '[bad', replacement: '' })
    })).status).toBe(400);

    expect((await fetch(`${base}/api/cypher-rules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ruleType: 'prefix', pattern: '', replacement: 'k-', priority: 10 })
    })).status).toBe(201);

    const preview = await (await fetch(`${base}/api/cypher/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: 'sky' })
    })).json();
    expect(preview.output).toBe('k-sky');

    // Grammar PUT
    expect((await fetch(`${base}/api/grammar`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wordOrder: ['verb', 'subject', 'object'], affixSlots: ['prefix', 'stem'], agreementRules: [] })
    })).status).toBe(200);

    // Corpus CRUD
    expect((await fetch(`${base}/api/corpus`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ english: 'star', phonemic: 'tula', interlinearGloss: 'star' })
    })).status).toBe(201);

    // JSON bulk import
    const imp = await fetch(`${base}/api/import-json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain: 'lexicon',
        content: JSON.stringify([{ gloss: 'moon', phonemic: 'luna', pos: 'noun' }])
      })
    });
    expect(imp.status).toBe(200);
    expect((await imp.json()).applied).toBe(1);

    // Removed local seed persistence routes return 404
    expect((await fetch(`${base}/api/seeds/status`)).status).toBe(404);
    expect((await fetch(`${base}/api/seeds/persist`, { method: 'POST' })).status).toBe(404);
  });

  it('requires authenticated and authorized Netlify Identity users for MongoDB writes', async () => {
    const driver = new InMemoryMongoDriver();
    await importSeedsToMongo({ seedDir, mongoDbName: 'test_db', driver });

    const verifyJwt = async (jwt: string) => {
      if (jwt === 'editor-jwt') {
        return { email: 'chris@example.com', roles: ['editor'], provider: 'netlify-identity' as const };
      }
      if (jwt === 'visitor-jwt') {
        return { email: 'stranger@example.com', roles: ['viewer'], provider: 'netlify-identity' as const };
      }
      return null;
    };

    server = createTestServer({
      backend: 'mongodb',
      mongoDriver: driver,
      netlifySiteUrl: 'https://gan.netlify.app',
      allowedEmails: ['chris@example.com'],
      requiredRole: 'editor',
      verifyJwt
    });
    const base = await listen(server);

    // 1. Unauthenticated visitor: can read bootstrap, marked readOnly, writes blocked with 401
    const unauthBoot = await (await fetch(`${base}/api/bootstrap`)).json();
    expect(unauthBoot.meta).toMatchObject({
      backend: 'mongodb',
      authRequired: true,
      authenticated: false,
      authorized: false,
      readOnly: true
    });
    expect((await fetch(`${base}/api/lexicon`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gloss: 'sky', phonemic: 'kela', pos: 'noun' })
    })).status).toBe(401);

    // 2. Authenticated but unauthorized user: marked readOnly, writes blocked with 403
    const visitorMeta = await (await fetch(`${base}/api/meta`, {
      headers: { Authorization: 'Bearer visitor-jwt' }
    })).json();
    expect(visitorMeta).toMatchObject({
      authenticated: true,
      authorized: false,
      readOnly: true
    });
    expect((await fetch(`${base}/api/lexicon`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer visitor-jwt' },
      body: JSON.stringify({ gloss: 'sky', phonemic: 'kela', pos: 'noun' })
    })).status).toBe(403);

    // 3. Authenticated & authorized editor: full CRUD commits directly to MongoDB
    const editorHeaders = {
      'Content-Type': 'application/json',
      Authorization: 'Bearer editor-jwt'
    };
    const editorBoot = await (await fetch(`${base}/api/bootstrap`, { headers: editorHeaders })).json();
    expect(editorBoot.meta).toMatchObject({
      authenticated: true,
      authorized: true,
      readOnly: false
    });
    const prevSyncedAt = editorBoot.meta.syncedAt;

    const createRes = await fetch(`${base}/api/lexicon`, {
      method: 'POST',
      headers: editorHeaders,
      body: JSON.stringify({ gloss: 'sky', phonemic: 'kela', pos: 'noun' })
    });
    expect(createRes.status).toBe(201);
    const { id: skyId } = await createRes.json();
    expect(skyId).toBe(2);

    // Verify MongoDB driver itself received the write and updated sync_meta
    const snap = await driver.readSnapshot();
    expect(snap.lexicon.some(doc => doc._id === skyId && doc.gloss === 'sky')).toBe(true);
    expect(snap.meta?.syncedAt).toBeTruthy();
    expect(snap.meta?.syncedAt).not.toBe(prevSyncedAt);

    // Verify update & delete
    expect((await fetch(`${base}/api/lexicon/${skyId}`, {
      method: 'PUT',
      headers: editorHeaders,
      body: JSON.stringify({ gloss: 'sky', phonemic: 'kelo', pos: 'noun' })
    })).status).toBe(200);
    expect((await driver.readSnapshot()).lexicon.find(doc => doc._id === skyId)?.phonemic).toBe('kelo');

    expect((await fetch(`${base}/api/lexicon/${skyId}`, {
      method: 'DELETE',
      headers: editorHeaders
    })).status).toBe(200);
    expect((await driver.readSnapshot()).lexicon.some(doc => doc._id === skyId)).toBe(false);

    // Verify bulk JSON import commits directly to MongoDB
    const importRes = await fetch(`${base}/api/import-json`, {
      method: 'PUT',
      headers: editorHeaders,
      body: JSON.stringify({
        domain: 'orthoRules',
        content: JSON.stringify([{ phonemicSeq: 's', scriptSeq: 'σ', priority: 50, direction: 'both' }])
      })
    });
    expect(importRes.status).toBe(200);
    expect((await driver.readSnapshot()).orthoRules).toHaveLength(1);
  });

  it('persists the language description end to end: form save -> MongoDB -> seed JSON in the repo -> reload', async () => {
    const driver = new InMemoryMongoDriver();
    await importSeedsToMongo({ seedDir, mongoDbName: 'test_db', driver });
    server = createTestServer({
      backend: 'mongodb',
      mongoDriver: driver,
      netlifySiteUrl: 'https://gan.netlify.app',
      verifyJwt: async jwt => (jwt === 'editor-jwt' ? { email: 'chris@example.com', roles: ['editor'], provider: 'netlify-identity' as const } : null)
    });
    const base = await listen(server);
    const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer editor-jwt' };

    // What the Sounds, Word forms and Sentence grammar forms send on Save.
    const description = {
      wordOrder: ['verb', 'subject', 'object'],
      affixSlots: ['prefix', 'stem', 'suffix'],
      agreementRules: [{ feature: 'number', targets: ['adjective'] }],
      phonology: {
        phonemes: [{ symbol: 'a', kind: 'vowel', ipa: 'a' }, { symbol: 'ts', kind: 'consonant', ipa: 't͡s' }],
        classes: [{ name: 'N', members: ['n', 'm'] }],
        syllableShapes: ['(C)V(C)'],
        forbidden: [{ pattern: '{N}{N}', message: 'no double nasals' }],
        stress: 'penultimate',
        rules: [{ name: 'w-glide', target: '', replacement: 'w', left: 'a+', right: '{V}' }]
      },
      morphology: {
        rules: [{ category: 'tense', value: 'past', appliesTo: ['verb'], realization: 'prefix', form: 'ba', lemmas: ['give'], notes: 'only "give" so far' }]
      },
      syntax: { nounPhraseOrder: ['article', 'noun', 'adjective', 'possessor'], possessorLinker: 'o', whPosition: 'in_situ', dropSubjectPronouns: true },
      pronouns: [{ person: '2', number: 'pl', case: 'subject', form: 'aeh' }]
    };
    expect((await fetch(`${base}/api/grammar`, { method: 'PUT', headers, body: JSON.stringify(description) })).status).toBe(200);

    // What the Letter shapes studio sends.
    const glyphUrl = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M10 10L90 90"/></svg>').toString('base64')}`;
    expect((await fetch(`${base}/api/ortho-rules`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ phonemicSeq: 'ts', scriptSeq: '\ue000', priority: 100, direction: 'both', glyphUrl })
    })).status).toBe(201);

    // 1. It is in the database.
    const stored = (await driver.readSnapshot()).grammar!.spec;
    expect(stored.phonology!.rules[0].name).toBe('w-glide');
    expect(stored.morphology!.rules[0]).toMatchObject({ form: 'ba', lemmas: ['give'] });
    expect(stored.syntax).toMatchObject({ possessorLinker: 'o', whPosition: 'in_situ', dropSubjectPronouns: true });
    expect(stored.pronouns).toHaveLength(1);

    // 2. The scheduled export writes it to the seed files that live in the repository.
    const exportDir = mkdtempSync(join(tmpdir(), 'conlang-persist-'));
    try {
      await exportMongoToSeeds({ seedDir: exportDir, mongoDbName: 'test_db', driver });
      const grammarOnDisk = JSON.parse(readFileSync(join(exportDir, 'grammar.seed.json'), 'utf8'));
      expect(grammarOnDisk).toEqual(JSON.parse(JSON.stringify(stored)));
      const orthoOnDisk = JSON.parse(readFileSync(join(exportDir, 'ortho_rules.seed.json'), 'utf8'));
      expect(orthoOnDisk.find((r: any) => r.phonemicSeq === 'ts')).toMatchObject({ scriptSeq: '\ue000', glyphUrl });

      // 3. Exporting again changes nothing, so the daily backup makes no spurious commits.
      const again = await exportMongoToSeeds({ seedDir: exportDir, mongoDbName: 'test_db', dryRun: true, driver });
      expect(again.domains.grammar.changed).toBe(false);
      expect(again.domains.orthoRules).toMatchObject({ added: 0, removed: 0 });

      // 4. A fresh database rebuilt from the repository files has the same language.
      const rebuilt = new InMemoryMongoDriver();
      await importSeedsToMongo({ seedDir: exportDir, mongoDbName: 'test_db', driver: rebuilt });
      const snapshot = await rebuilt.readSnapshot();
      expect(snapshot.grammar!.spec).toEqual(stored);
      expect(snapshot.orthoRules.find(r => r.phonemicSeq === 'ts')!.glyphUrl).toBe(glyphUrl);
    } finally {
      rmSync(exportDir, { recursive: true, force: true });
    }

    // 5. And it is what the app loads.
    const boot = await (await fetch(`${base}/api/bootstrap`)).json();
    expect(boot.grammar.morphology.rules[0].form).toBe('ba');
    expect(boot.orthoRules.some((r: any) => r.glyphUrl === glyphUrl)).toBe(true);
  });

  it('evaluates Netlify Identity JWTs cleanly via evaluateAuth', async () => {
    const headers = new Headers({ Authorization: 'Bearer fake-netlify-jwt' });
    const auth = await evaluateAuth(headers, {
      backend: 'mongodb',
      netlifySiteUrl: 'https://gan.netlify.app',
      verifyJwt: async (jwt, siteUrl) => {
        if (jwt === 'fake-netlify-jwt' && siteUrl === 'https://gan.netlify.app') {
          return { email: 'chris@example.com', roles: ['editor'], provider: 'netlify-identity' };
        }
        return null;
      }
    });
    expect(auth.authenticated).toBe(true);
    expect(auth.authorized).toBe(true);
    expect(auth.user).toEqual({
      email: 'chris@example.com',
      roles: ['editor'],
      provider: 'netlify-identity'
    });
  });
});
