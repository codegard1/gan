#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Command } from 'commander';
import { z } from 'zod';
import { getDatabase, projectRoot } from '../db/client.js';
import { CorpusEntrySchema, GrammarSpecSchema, LexiconEntrySchema, OrthoRuleSchema } from '../core/types.js';
import { addCorpusEntry } from '../core/corpus.js';
import { resolveWord } from '../core/lexicon.js';
import { checkRoundTrip, decode, encode } from '../core/orthography.js';

const program = new Command().name('conlang');
const readSeed = (name: string): unknown => JSON.parse(readFileSync(resolve(projectRoot, 'data/seed', name), 'utf8'));

program.command('init').description('Initialize the local database').action(() => {
  getDatabase();
  console.log('Database initialized.');
});

program.command('seed').description('Load placeholder seed data').action(() => {
  const lexicon = z.array(LexiconEntrySchema).parse(readSeed('lexicon.seed.json'));
  const rules = z.array(OrthoRuleSchema).parse(readSeed('ortho_rules.seed.json'));
  const corpus = z.array(CorpusEntrySchema).parse(readSeed('corpus.seed.json'));
  GrammarSpecSchema.parse(readSeed('grammar.seed.json'));
  const db = getDatabase();
  db.exec('BEGIN');
  try {
    for (const entry of lexicon) {
      db.prepare(`INSERT INTO lexicon (gloss, phonemic, script_form, pos, notes)
        SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM lexicon WHERE gloss = ? AND pos = ? AND is_override = 1)`)
        .run(entry.gloss, entry.phonemic, entry.scriptForm ?? null, entry.pos, entry.notes ?? null, entry.gloss, entry.pos);
    }
    for (const rule of rules) {
      db.prepare(`INSERT INTO ortho_rules (phonemic_seq, script_seq, context_left, context_right, priority, direction)
        SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS
        (SELECT 1 FROM ortho_rules WHERE phonemic_seq = ? AND script_seq = ? AND context_left IS ? AND context_right IS ? AND priority = ? AND direction = ?)`)
        .run(rule.phonemicSeq, rule.scriptSeq, rule.contextLeft ?? null, rule.contextRight ?? null, rule.priority, rule.direction,
          rule.phonemicSeq, rule.scriptSeq, rule.contextLeft ?? null, rule.contextRight ?? null, rule.priority, rule.direction);
    }
    for (const entry of corpus) {
      const exists = db.prepare('SELECT 1 FROM corpus WHERE english = ? AND phonemic IS ?').get(entry.english, entry.phonemic ?? null);
      if (!exists) addCorpusEntry(entry, db);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  console.log('Seed data loaded.');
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
  const db = getDatabase();
  const rows = db.prepare('SELECT gloss, phonemic, script_form FROM lexicon ORDER BY id').all() as { gloss: string; phonemic: string; script_form: string | null }[];
  const forms = new Map<string, Set<string>>();
  for (const row of rows) {
    const result = checkRoundTrip(row.phonemic, db);
    const script = row.script_form ?? result.script;
    const decoded = row.script_form === null ? result.decoded : decode(script, db).candidates;
    if (decoded.length !== 1 || decoded[0] !== row.phonemic) {
      console.log(`Round-trip issue: ${row.gloss}: ${script} -> ${decoded.join(', ') || '(none)'}`);
    }
    const phonemes = forms.get(script) ?? new Set<string>();
    phonemes.add(row.phonemic);
    forms.set(script, phonemes);
  }
  for (const [script, phonemes] of forms) {
    if (phonemes.size > 1) console.log(`Collision: ${script} -> ${[...phonemes].join(', ')}`);
  }
  console.log(`Checked ${rows.length} entries.`);
});

program.parse();
