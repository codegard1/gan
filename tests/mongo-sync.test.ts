import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { InMemoryMongoDriver } from '../src/db/mongo.js';
import { exportMongoToSeeds, importSeedsToMongo } from '../src/sync/mongo-sync.js';

function writeTempSeeds(dir: string): void {
  writeFileSync(
    join(dir, 'lexicon.seed.json'),
    JSON.stringify([
      { gloss: 'ball', phonemic: 'kerr', pos: 'noun' },
      { gloss: 'dog', phonemic: 'doga', pos: 'noun' },
      { gloss: 'sun', phonemic: 'znu', pos: 'noun' }
    ], null, 2) + '\n'
  );
  writeFileSync(
    join(dir, 'ortho_rules.seed.json'),
    JSON.stringify([
      { phonemicSeq: 'a', scriptSeq: 'α', priority: 100, direction: 'both' }
    ], null, 2) + '\n'
  );
  writeFileSync(
    join(dir, 'cypher_rules.seed.json'),
    JSON.stringify([
      { ruleType: 'char_map', pattern: 'a', replacement: 'o', priority: 10 }
    ], null, 2) + '\n'
  );
  writeFileSync(
    join(dir, 'grammar.seed.json'),
    JSON.stringify({ wordOrder: ['verb', 'subject', 'object'], affixSlots: ['prefix', 'stem', 'suffix'], agreementRules: [] }, null, 2) + '\n'
  );
  writeFileSync(
    join(dir, 'corpus.seed.json'),
    JSON.stringify([
      { english: 'The dog', phonemic: 'doga', interlinearGloss: 'dog' }
    ], null, 2) + '\n'
  );
}

describe('bidirectional MongoDB <-> seed JSON sync', () => {
  let driver: InMemoryMongoDriver;
  let seedDir: string;

  beforeEach(() => {
    driver = new InMemoryMongoDriver();
    seedDir = mkdtempSync(join(tmpdir(), 'conlang-mongo-sync-'));
    writeTempSeeds(seedDir);
  });

  afterEach(() => {
    rmSync(seedDir, { recursive: true, force: true });
  });

  it('imports seed JSON into MongoDB with dry-run support and prunes removed rows', async () => {
    const dry = await importSeedsToMongo({ seedDir, mongoDbName: 'test_db', dryRun: true, driver });
    expect(dry.direction).toBe('import');
    expect(dry.dryRun).toBe(true);
    expect(dry.domains.lexicon.added).toBe(3);
    expect(await driver.readSyncTimestamp()).toBeNull();

    const imported = await importSeedsToMongo({ seedDir, mongoDbName: 'test_db', dryRun: false, driver });
    expect(imported.domains.lexicon.sourceCount).toBe(3);
    expect(await driver.readSyncTimestamp()).toBeTruthy();

    // Remove one lexicon entry from local seeds and verify import prunes it in MongoDB
    writeFileSync(
      join(seedDir, 'lexicon.seed.json'),
      JSON.stringify([
        { gloss: 'ball', phonemic: 'kerr', pos: 'noun' },
        { gloss: 'sun', phonemic: 'znu', pos: 'noun' }
      ], null, 2) + '\n'
    );
    const prune = await importSeedsToMongo({ seedDir, mongoDbName: 'test_db', dryRun: false, driver });
    expect(prune.domains.lexicon.removed).toBe(1);
    expect((await driver.readSnapshot()).lexicon).toHaveLength(2);
  });

  it('exports MongoDB snapshot back to canonical seed JSON with dry-run diff detection', async () => {
    await importSeedsToMongo({ seedDir, mongoDbName: 'test_db', dryRun: false, driver });

    // Direct MongoDB mutation simulating a web edit
    await driver.upsertDoc('lexicon', {
      _id: 99,
      gloss: 'sky',
      phonemic: 'kela',
      scriptForm: null,
      pos: 'noun',
      isOverride: true,
      source: 'manual',
      notes: 'added online',
      updatedAt: new Date().toISOString()
    });

    const dryExport = await exportMongoToSeeds({ seedDir, mongoDbName: 'test_db', dryRun: true, driver });
    expect(dryExport.direction).toBe('export');
    expect(dryExport.dryRun).toBe(true);
    expect(dryExport.domains.lexicon.added).toBe(1);
    expect(readFileSync(join(seedDir, 'lexicon.seed.json'), 'utf8')).not.toContain('sky');

    const exportDir = mkdtempSync(join(tmpdir(), 'conlang-mongo-export-'));
    try {
      const realExport = await exportMongoToSeeds({ seedDir: exportDir, mongoDbName: 'test_db', dryRun: false, driver });
      expect(realExport.domains.lexicon.sourceCount).toBe(4);
      const exportedLex = JSON.parse(readFileSync(join(exportDir, 'lexicon.seed.json'), 'utf8'));
      expect(exportedLex.map((e: any) => e.gloss)).toEqual(['ball', 'dog', 'sky', 'sun']);
      expect(exportedLex.every((e: any) => !('id' in e) && !('_id' in e) && !('updatedAt' in e))).toBe(true);

      // Re-running dry export against same dir shows zero drift
      const clean = await exportMongoToSeeds({ seedDir: exportDir, mongoDbName: 'test_db', dryRun: true, driver });
      expect(clean.domains.lexicon.added).toBe(0);
      expect(clean.domains.lexicon.removed).toBe(0);
      expect(clean.domains.grammar.changed).toBe(false);
    } finally {
      rmSync(exportDir, { recursive: true, force: true });
    }
  });
});
