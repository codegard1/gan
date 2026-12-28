#!/usr/bin/env node
import { Command } from 'commander';
import { getDatabase } from '../db/client.js';
import { resolveWord } from '../core/lexicon.js';
import { checkLexiconConsistency, decode, encode } from '../core/orthography.js';
import { getSeedSyncStatus, persistSeeds, seedDatabase } from '../core/seeds.js';
import { startWebServer } from '../web/server.js';

const program = new Command().name('conlang');

program.command('init').description('Initialize the local database').action(() => {
  getDatabase();
  console.log('Database initialized.');
});

program
  .command('seed')
  .description('Load baseline seed data into the local database')
  .option('-r, --reset', 'Replace all database contents with the seed baseline', false)
  .action((opts: { reset: boolean }) => {
    const result = seedDatabase({ reset: opts.reset });
    console.log(result.mode === 'reset' ? 'Database reset to seed baseline.' : 'Seed data loaded.');
  });

program
  .command('status')
  .description('Compare the local database against data/seed/*.seed.json')
  .action(() => {
    console.log(JSON.stringify(getSeedSyncStatus(), null, 2));
  });

program
  .command('persist')
  .description('Persist the current local database baseline back to data/seed/*.seed.json')
  .action(() => {
    const result = persistSeeds();
    console.log(`Persisted baseline to ${result.files.join(', ')}.`);
  });

program
  .command('serve')
  .description('Start the LAN-accessible Conlang Workbench web service')
  .option('--host <host>', 'Host interface to bind', process.env.HOST ?? '0.0.0.0')
  .option('--port <port>', 'Port to listen on', process.env.PORT ?? '3000')
  .option('--token <token>', 'Optional CONLANG_TOKEN required for write operations')
  .action(async (opts: { host: string; port: string; token?: string }) => {
    const port = Number(opts.port);
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      throw new Error(`Invalid port: ${opts.port}`);
    }
    await startWebServer({ host: opts.host, port, token: opts.token });
  });

program.command('lookup <gloss>').description('Resolve a gloss').action((gloss: string) => {
  const token = resolveWord(gloss);
  const result = encode(token.phonemic);
  console.log(JSON.stringify({ ...token, script: token.scriptForm ?? result.script, warnings: result.warnings }, null, 2));
});

const ortho = program.command('ortho').description('Inspect orthography');
ortho.command('encode <text>').action((text: string) => console.log(JSON.stringify(encode(text), null, 2)));
ortho.command('decode <text>').action((text: string) => console.log(JSON.stringify(decode(text), null, 2)));

program.command('check').description('Check lexicon round trips and collisions').action(() => {
  const report = checkLexiconConsistency();
  for (const issue of report.roundTripIssues) {
    console.log(`Round-trip issue: ${issue.gloss}: ${issue.script} -> ${issue.decoded.join(', ') || '(none)'}`);
  }
  for (const collision of report.collisions) {
    console.log(`Collision: ${collision.script} -> ${collision.phonemes.join(', ')}`);
  }
  console.log(`Checked ${report.checkedCount} entries.`);
});

program.parse();
