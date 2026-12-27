# Conlang Workbench

A local-first, deterministic conlang documentation scaffold. Requires Node.js 26
and npm. SQLite access uses Node's built-in `node:sqlite` module.

```sh
npm install
npm run build
npm test
npm run conlang -- init
npm run conlang -- seed
npm run conlang -- lookup sun
npm run conlang -- ortho encode suna
npm run conlang -- ortho decode sυnα
npm run conlang -- check
```

The local database is `data/conlang.db`. Seed values are placeholders, not a
proposed conlang; seeding again does not replace existing manual entries.
The grammar validator is intentionally a stub. Cypher rules are applied in
priority order: `char_map` replaces literal occurrences, `prefix` and `suffix`
add their replacement, and `sound_change` applies a JavaScript regular
expression globally. Orthography context expressions match the end of the
preceding or the start of the following **phonemic** text. Rule priority breaks
encoding ties before sequence length; decoding reports distinct readings.
