import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../src/db/client.js';
import { addCorpusEntry, listCorpusEntries } from '../src/core/corpus.js';
import { createCypherRule } from '../src/core/cypher.js';
import { saveGrammarSpec } from '../src/core/grammar.js';
import { createLexiconEntry, upsertManualEntry } from '../src/core/lexicon.js';
import { createOrthoRule } from '../src/core/orthography.js';
import {
  ensureBootstrappedDatabase,
  getSeedSyncStatus,
  persistSeeds,
  seedDatabase
} from '../src/core/seeds.js';

function writeTempSeeds(dir: string): void {
  writeFileSync(
    join(dir, 'lexicon.seed.json'),
    JSON.stringify([{ gloss: 'sun', phonemic: 'suna', pos: 'noun', notes: 'Placeholder' }], null, 2) + '\n'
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

describe('seeds persistence loop', () => {
  let db: DatabaseSync;
  let seedDir: string;

  beforeEach(() => {
    db = openDatabase(':memory:');
    seedDir = mkdtempSync(join(tmpdir(), 'conlang-seeds-'));
    writeTempSeeds(seedDir);
  });

  afterEach(() => {
    db.close();
    rmSync(seedDir, { recursive: true, force: true });
  });

  it('bootstraps an empty database and reports in-sync status', () => {
    expect(ensureBootstrappedDatabase(db, seedDir)).toBe(true);
    expect(ensureBootstrappedDatabase(db, seedDir)).toBe(false);
    const status = getSeedSyncStatus({ db, seedDir });
    expect(status.inSync).toBe(true);
  });

  it('detects drift across all 5 domains, persists atomically, and resets scratch edits', () => {
    seedDatabase({ db, seedDir, reset: true });
    expect(getSeedSyncStatus({ db, seedDir }).inSync).toBe(true);

    createLexiconEntry({ gloss: 'star', phonemic: 'tala', pos: 'noun' }, db);
    createOrthoRule({ phonemicSeq: 't', scriptSeq: 'τ', priority: 50, direction: 'both' }, db);
    createCypherRule({ ruleType: 'char_map', pattern: 'e', replacement: 'i', priority: 10 }, db);
    saveGrammarSpec({ wordOrder: ['subject', 'object', 'verb'], affixSlots: ['stem', 'suffix'], agreementRules: [{ feature: 'number', targets: ['verb'] }] }, db);
    addCorpusEntry({ english: 'star', phonemic: 'tala', rawScript: 'τ', interlinearGloss: 'star' }, db);

    const dirty = getSeedSyncStatus({ db, seedDir });
    expect(dirty.inSync).toBe(false);
    expect(dirty.domains.lexicon.inSync).toBe(false);
    expect(dirty.domains.orthoRules.inSync).toBe(false);
    expect(dirty.domains.cypherRules.inSync).toBe(false);
    expect(dirty.domains.grammar.inSync).toBe(false);
    expect(dirty.domains.corpus.inSync).toBe(false);

    persistSeeds({ db, seedDir });
    expect(getSeedSyncStatus({ db, seedDir }).inSync).toBe(true);

    const snapshot = readFileSync(join(seedDir, 'lexicon.seed.json'), 'utf8');
    const corpusSnapshot = readFileSync(join(seedDir, 'corpus.seed.json'), 'utf8');

    // Scratch mutation followed by reset restores persisted baseline and idempotently preserves review reasons
    createLexiconEntry({ gloss: 'temp', phonemic: 'tmp', pos: 'noun' }, db);
    expect(getSeedSyncStatus({ db, seedDir }).inSync).toBe(false);

    seedDatabase({ db, seedDir, reset: true });
    expect(getSeedSyncStatus({ db, seedDir }).inSync).toBe(true);

    const corpusAfterReset = listCorpusEntries(db);
    const starEntry = corpusAfterReset.find(e => e.english === 'star');
    expect(starEntry?.needsReview).toBe(true);
    expect(starEntry?.reviewReason).toBe('Script and phonemic transcription conflict');

    persistSeeds({ db, seedDir });
    expect(readFileSync(join(seedDir, 'lexicon.seed.json'), 'utf8')).toBe(snapshot);
    expect(readFileSync(join(seedDir, 'corpus.seed.json'), 'utf8')).toBe(corpusSnapshot);
  });

  it('preserves manual lexicon overrides during additive seeding', () => {
    seedDatabase({ db, seedDir, reset: true });
    upsertManualEntry({ gloss: 'sun', phonemic: 'sola', pos: 'noun' }, db);

    seedDatabase({ db, seedDir, reset: false });
    const row = db.prepare("SELECT phonemic FROM lexicon WHERE gloss = 'sun' AND is_override = 1").get() as { phonemic: string };
    expect(row.phonemic).toBe('sola');
  });
});
