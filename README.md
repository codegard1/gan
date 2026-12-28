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

## Web Service & LAN Access (Next.js + Fluent UI 2)

Run `npm run build && npm run serve` (or `npm run dev` for development) to
start the Next.js + React + Fluent UI 2 workbench. By default it binds to
`0.0.0.0:3000` so devices on the same LAN can access it.

- **Local SQLite mode** (default): full read/write editing of all 5 domains
  (`lexicon`, `ortho_rules`, `cypher_rules`, `grammar`, `corpus`) with live
  `SQLite ↔ data/seed/*.seed.json` persistence, Monaco JSON Studio with live
  Schema + Zod + Regex diagnostics, sortable/filterable tables, and image-glyph
  orthography rendering.
- **Lexicon backfill**: `npm run backfill` (or `npm run conlang -- backfill --count 3000`)
  populates common English words with proper POS tags and `notes: "backfilled"`
  so the Live Translator can report exact `% Manual / % Grammar / % Pattern / % Cypher`
  provenance metrics.
- **Production Netlify + Read-Only MongoDB mode**:
  - `netlify.toml` configures deployment with `@netlify/plugin-nextjs`.
  - Set `MONGODB_URI`, `MONGODB_DB`, and `DATA_BACKEND=mongodb` in production to
    serve the public web app in read-only mode from MongoDB.
  - Set `NETLIFY_SITE_URL` / `NEXT_PUBLIC_NETLIFY_IDENTITY_ENABLED=true` to
    enable Netlify Identity sign-in and JWT verification.
  - Synchronize your local SQLite database into MongoDB with:
    ```sh
    MONGODB_URI="mongodb+srv://..." npm run sync:mongo
    # preview diff only:
    MONGODB_URI="mongodb+srv://..." npm run sync:mongo -- --dry-run
    ```
- `CONLANG_TOKEN`: optional shared secret for write protection in local SQLite
  mode. When set, reads and stateless playground previews remain open, while
  mutations require `Authorization: Bearer <token>` or `X-Conlang-Token: <token>`.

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
