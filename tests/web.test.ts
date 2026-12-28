import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../src/db/client.js';
import { createWebServer } from '../src/web/server.js';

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

describe('web workbench server', () => {
  let db: DatabaseSync;
  let seedDir: string;
  let server: Server | undefined;

  beforeEach(() => {
    db = openDatabase(':memory:');
    seedDir = mkdtempSync(join(tmpdir(), 'conlang-web-'));
    writeTempSeeds(seedDir);
  });

  afterEach(async () => {
    if (server) {
      await closeServer(server);
      server = undefined;
    }
    db.close();
    rmSync(seedDir, { recursive: true, force: true });
  });

  it('serves the UI, supports CRUD across all 5 domains, and executes the persistence loop', async () => {
    server = createWebServer({ db, seedDir });
    const base = await listen(server);

    const htmlRes = await fetch(`${base}/`);
    expect(htmlRes.status).toBe(200);
    expect(await htmlRes.text()).toContain('Conlang Workbench');

    const initialStatus = await (await fetch(`${base}/api/seeds/status`)).json();
    expect(initialStatus.inSync).toBe(true);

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
    const badOrtho = await fetch(`${base}/api/ortho-rules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phonemicSeq: 'x', scriptSeq: 'χ', contextLeft: '[invalid' })
    });
    expect(badOrtho.status).toBe(400);

    const orthoCreate = await fetch(`${base}/api/ortho-rules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phonemicSeq: 't', scriptSeq: 'τ', priority: 100, direction: 'both' })
    });
    expect(orthoCreate.status).toBe(201);

    // Cypher CRUD + preview
    const badCypher = await fetch(`${base}/api/cypher-rules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ruleType: 'sound_change', pattern: '[bad', replacement: '' })
    });
    expect(badCypher.status).toBe(400);

    const cypherCreate = await fetch(`${base}/api/cypher-rules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ruleType: 'prefix', pattern: '', replacement: 'k-', priority: 10 })
    });
    expect(cypherCreate.status).toBe(201);

    const preview = await (await fetch(`${base}/api/cypher/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: 'sky' })
    })).json();
    expect(preview.output).toBe('k-sky');

    // Grammar PUT
    const gramRes = await fetch(`${base}/api/grammar`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wordOrder: ['verb', 'subject', 'object'], affixSlots: ['prefix', 'stem'], agreementRules: [] })
    });
    expect(gramRes.status).toBe(200);

    // Corpus CRUD
    const corpusCreate = await fetch(`${base}/api/corpus`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ english: 'star', phonemic: 'tula', interlinearGloss: 'star' })
    });
    expect(corpusCreate.status).toBe(201);

    // Translate, ortho, check
    const tr = await (await fetch(`${base}/api/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ glosses: ['sun', 'star'] })
    })).json();
    expect(tr.phonemic).toBe('suna tula');
    expect(tr.script).toBe('sυnα τυlα');

    const check = await (await fetch(`${base}/api/check`)).json();
    expect(check.checkedCount).toBe(2);

    const live = await fetch(`${base}/api/translate/live`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Do you want the red ball?', mood: 'auto' })
    });
    expect(live.status).toBe(200);
    const liveBody = await live.json();
    expect(liveBody.mood).toBe('interrogative');
    expect(liveBody.layer1).toBeTruthy();
    expect(liveBody.layer2).toBeTruthy();
    expect(liveBody.layer3).toBeTruthy();
    expect(liveBody.layer4).toBeTruthy();
    expect(liveBody.layer5).toBeTruthy();

    // Persistence loop: dirty -> persist -> clean -> scratch delete -> reset -> restored
    expect((await (await fetch(`${base}/api/seeds/status`)).json()).inSync).toBe(false);
    const persisted = await fetch(`${base}/api/seeds/persist`, { method: 'POST' });
    expect(persisted.status).toBe(200);
    expect((await persisted.json()).status.inSync).toBe(true);

    expect((await fetch(`${base}/api/lexicon/${lexId}`, { method: 'DELETE' })).status).toBe(200);
    expect((await (await fetch(`${base}/api/seeds/status`)).json()).inSync).toBe(false);

    const reset = await fetch(`${base}/api/seeds/reset`, { method: 'POST' });
    expect(reset.status).toBe(200);
    expect((await reset.json()).status.inSync).toBe(true);
    const afterReset = await (await fetch(`${base}/api/lexicon?search=star`)).json();
    expect(afterReset).toHaveLength(1);
    expect(afterReset[0].phonemic).toBe('tula');
  });

  it('enforces CONLANG_TOKEN on mutating endpoints while leaving reads and previews open', async () => {
    server = createWebServer({ db, seedDir, token: 'secret-123' });
    const base = await listen(server);

    const metaUnauth = await (await fetch(`${base}/api/meta`)).json();
    expect(metaUnauth).toMatchObject({ name: 'Conlang Workbench', authRequired: true, authenticated: false });

    // Reads & stateless previews stay open
    expect((await fetch(`${base}/api/lexicon`)).status).toBe(200);
    expect((await fetch(`${base}/api/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ glosses: ['sun'] })
    })).status).toBe(200);

    // Writes blocked without token
    expect((await fetch(`${base}/api/lexicon`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gloss: 'sky', phonemic: 'kela', pos: 'noun' })
    })).status).toBe(401);
    expect((await fetch(`${base}/api/seeds/persist`, { method: 'POST' })).status).toBe(401);
    expect((await fetch(`${base}/api/seeds/reset`, { method: 'POST' })).status).toBe(401);

    // Writes allowed with X-Conlang-Token and Authorization: Bearer
    expect((await fetch(`${base}/api/lexicon`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Conlang-Token': 'secret-123' },
      body: JSON.stringify({ gloss: 'sky', phonemic: 'kela', pos: 'noun' })
    })).status).toBe(201);

    expect((await fetch(`${base}/api/seeds/persist`, {
      method: 'POST',
      headers: { Authorization: 'Bearer secret-123' }
    })).status).toBe(200);

    const metaAuth = await (await fetch(`${base}/api/meta`, {
      headers: { Authorization: 'Bearer secret-123' }
    })).json();
    expect(metaAuth.authenticated).toBe(true);
  });
});
