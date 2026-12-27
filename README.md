# Conlang Workbench

A local-first, deterministic conlang documentation scaffold. Requires Node.js 26
and npm. SQLite access uses Node's built-in `node:sqlite` module.

```sh
npm install
npm run build
npm test
npm run conlang -- init
npm run conlang -- seed
npm run conlang -- status
npm run conlang -- persist
npm run conlang -- lookup sun
npm run conlang -- ortho encode suna
npm run conlang -- ortho decode sυnα
npm run conlang -- check
npm run serve
```

## Web Service & LAN Access

Run `npm run serve` (or `npm run conlang -- serve`) to start the central SQLite
web workbench. By default it binds to `0.0.0.0:3000` and prints both
`http://localhost:3000` and detected LAN URLs (`http://<lan-ip>:3000`).

- `HOST`: interface to bind (default `0.0.0.0`)
- `PORT`: port to listen on (default `3000`)
- `CONLANG_TOKEN`: optional shared secret for write protection. When unset, the
  workbench allows open read/write access on the LAN. When set, reads and
  stateless playground previews remain open, while mutations and seed
  persist/reset operations require `Authorization: Bearer <token>` or
  `X-Conlang-Token: <token>`.

## Persistence Loop (`Seeds ↔ SQLite`)

`data/conlang.db` is the live central working database (gitignored, WAL mode
enabled), while `data/seed/*.seed.json` stores the tracked baseline for all
five domains (`lexicon`, `ortho_rules`, `cypher_rules`, `grammar`, `corpus`).

- **Bootstrap / Seed**: On startup, an empty database is automatically
  initialized and seeded. `npm run conlang -- seed` is additive and preserves
  existing manual overrides; `npm run conlang -- seed --reset` replaces the
  database with the seed baseline.
- **Inspect drift**: `npm run conlang -- status` (and the header badge in the
  web UI) compares SQLite contents against `data/seed/*.seed.json`.
- **Persist baseline**: `npm run conlang -- persist` (or **Persist to Seeds**
  in the web UI) validates all domains with Zod, strips ephemeral IDs and
  timestamps, sorts canonically, and atomically updates `data/seed/*.seed.json`.

The local database is `data/conlang.db`. Seed values are placeholders, not a
proposed conlang; seeding again does not replace existing manual entries.
The grammar validator is intentionally a stub. Cypher rules are applied in
priority order: `char_map` replaces literal occurrences, `prefix` and `suffix`
add their replacement, and `sound_change` applies a JavaScript regular
expression globally. Orthography context expressions match the end of the
preceding or the start of the following **phonemic** text. Rule priority breaks
encoding ties before sequence length; decoding reports distinct readings.
