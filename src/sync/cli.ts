#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { exportMongoToSeeds, importSeedsToMongo } from './mongo-sync.js';

function printHelp(): void {
  console.log(`Usage: node dist/sync/cli.js <import|export> [options]

Subcommands:
  import    Import data/seed/*.seed.json into MongoDB (replaces collections)
  export    Export MongoDB snapshot into canonical data/seed/*.seed.json

Options:
  --dry-run          Compute and print diff without writing changes
  --seed-dir <path>  Path to seed JSON directory (default: data/seed)
  --uri <uri>        MongoDB connection URI (defaults to MONGODB_URI env var)
  --db <name>        MongoDB database name (defaults to MONGODB_DB or conlang_workbench)
  -h, --help         Show this help message`);
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      'dry-run': { type: 'boolean', default: false },
      'seed-dir': { type: 'string' },
      uri: { type: 'string' },
      db: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false }
    }
  });

  if (values.help || positionals.length === 0) {
    printHelp();
    process.exit(values.help ? 0 : 1);
  }

  const command = positionals[0];
  const opts = {
    dryRun: Boolean(values['dry-run']),
    seedDir: values['seed-dir'],
    mongoUri: values.uri,
    mongoDbName: values.db
  };

  if (command === 'import') {
    const report = await importSeedsToMongo(opts);
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  if (command === 'export') {
    const report = await exportMongoToSeeds(opts);
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  console.error(`Unknown subcommand: ${command}`);
  printHelp();
  process.exit(1);
}

main().catch(error => {
  console.error((error as Error).message ?? error);
  process.exit(1);
});
