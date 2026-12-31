# Conlang Workbench

A web-first, deterministic constructed language workbench for **Gan**, built with **Next.js 15**, **React 19**, **Fluent UI 2**, **Monaco Editor**, and **MongoDB**.

## Describing the language

The app's job is to account for what English does (endings, helper words, word order) and map each of those onto Gan. The language is described through forms, a piece at a time. Nothing is required up front, and anything not yet described is reported rather than guessed.

| Tab | What goes there |
| :--- | :--- |
| **Daily review** | Progress metrics (words and sentences you have approved, by part of speech, English constructions covered) and a daily set of words and sentences to confirm or correct, with a streak. |
| **English checklist** | A catalogue of English constructions (past tense, dummy "do", plurals, questions, ...). Each row is translated live and marked *Mapped*, *Needs your rule*, or *Not recognised yet*. |
| **Sounds** | Sound inventory, sound classes, syllable shapes, forbidden sequences, and ordered sound rules. Includes a tester and a lexicon conformance check. |
| **Letter shapes** | Turn a photo of handwriting into a clean vector letter (automatic trace, or redraw over the photo with a fixed pen) and attach it to an orthography rule. |
| **Word forms** | One rule per grammatical meaning (past, plural, negative, ...): prefix, suffix, circumfix, separate word, reduplication, or irregular replacement, with optional conditions and per-word exceptions. |
| **Sentence grammar** | Clause and noun-phrase order, adpositions, possessors, question words, mood words, agreement, pronoun table. Starts with a **Parameters and universals** card. |
| **Corpus** | Reference sentences double as a regression check: each is retranslated with the current rules and compared. |

### Where the description is stored

Everything entered in these forms is part of the same five data sets the app has always had, so it follows the same path: **Save** writes to MongoDB, and the scheduled export commits it to `data/seed/*.seed.json` in this repository.

- Sounds, word-form rules, sentence grammar and the pronoun table are sections of the single grammar document (`grammar_spec` collection, `grammar.seed.json`).
- Letter shapes are stored on their orthography rule as an inline SVG (`ortho_rules` collection, `ortho_rules.seed.json`).

Review progress is not stored separately: a word counts as approved once it is a hand-entered lexicon entry, a sentence once it is an unflagged corpus entry, and streaks are derived from the timestamps on those records.

`tests/web.test.ts` covers the whole loop: form save, database, export to seed files, and rebuilding a database from those files. Without `MONGODB_URI` the app runs from the seed files in memory and saved changes do not survive a restart.

### How a sentence is translated

1. **Parse** the English and detect mood.
2. **Analyse** endings and helper words into features (`walked` → `walk` + past; `did not see` → `see` + past + negative; `dogs` → `dog` + plural). Dummy words such as "do" are removed.
3. **Reorder** phrases by the Sentence grammar settings.
4. **Realise** each word: look up the stem, apply the Word forms rule for each feature, then apply sound rules at the joins (`ba+ef` → `bawef`). A feature with no rule is left out and listed under *Not yet covered*. An exact lexicon entry for an inflected English word (for example `wanted`) always wins over the rules.
5. **Write** the result in the script.

Feature analysis is active when the grammar has a `morphology` section (switch at the top of **Word forms**). Without it, the translator behaves as it did before these forms existed.

### Pattern notation (sound rules, conditions)

Patterns are regular expressions with three additions: `{Name}` is a sound class (`{C}` and `{V}` are built in), `+` is the join between a stem and an affix, and `#` is the edge of a word. A sound rule reads "*this* becomes *that* after *left* and before *right*"; an empty *this* inserts. Rules that mention `+` run first, while the joins are still visible. Rules scoped "across words" see `#w1#w2#`.

### Parameters and universals

The Sentence grammar settings are also shown as parameter values in the Principles and Parameters sense (basic order, head direction, null subject, question-word movement, copula), each with the translation step it switches. They are checked against Greenberg's implicational universals (1, 2, 3, 4, 9, 12, 17, 18, 20, 27). A mismatch is flagged as *unusual*, never as an error, with a one-click change where one exists.

### Not handled yet

Relative clauses, conditionals, "there is", dummy "it", passive "by" phrases, modal verbs as a class, "going to" future, "of" possession, coordinated noun phrases, reflexives, plural "you", noun classes or gender, infixes, and partial reduplication. These are listed in the English checklist and are translated word for word.

## Architecture

- **Pure TypeScript core & engine** (`src/core/*`, `src/engine/*`): no SQLite or native database bindings. All linguistic modules run identically on the server and in the browser.
- **Minimal Netlify Function usage**:
  - Initial page load makes **1 request**: `GET /api/bootstrap`.
  - **Live Translator**, **Orthography Encode/Decode**, **Cypher Preview**, **Consistency Checks**, and **Monaco JSON Zod/Regex Validation** all execute **100% client-side** with zero serverless function calls.
  - Serverless API routes are only invoked when an authenticated editor commits changes.
- **Storage backends**:
  - **MongoDB mode** (when `MONGODB_URI` is set or `DATA_BACKEND=mongodb`): loads initial state from MongoDB (cached in memory with `sync_meta.syncedAt` coherence) and commits all authenticated edits directly to MongoDB.
  - **Seed JSON fallback mode** (when `MONGODB_URI` is not set): loads an in-memory store directly from `data/seed/*.seed.json` so local development works with zero database setup.

## Local Development

Requires **Node.js 22+**.

```sh
npm install
npm run dev
```

By default, without `MONGODB_URI` set, the app initializes in memory from `data/seed/*.seed.json`. To develop against a live MongoDB database, set:

```sh
MONGODB_URI="mongodb+srv://..." MONGODB_DB="conlang_workbench" npm run dev
```

Other commands:

```sh
npm test       # Run Vitest unit & integration suite
npm run build  # Copy Monaco assets, compile sync CLI, and run next build
npm run serve  # Serve production Next.js build on 0.0.0.0:3000
```

## Netlify Configuration & Auth

`netlify.toml` configures deployment with `@netlify/plugin-nextjs` and `.node-version` targets Node.js **22**.

Configure the following environment variables in **Netlify → Site configuration → Environment variables** (include **Functions** and **Builds** scopes):

| Variable | Required | Description |
| :--- | :--- | :--- |
| `MONGODB_URI` | Yes (prod) | MongoDB connection URI (read/write user so authenticated editors can commit changes). |
| `MONGODB_DB` | No | MongoDB database name (defaults to `conlang_workbench`). |
| `NETLIFY_SITE_URL` | Yes (auth) | Canonical site URL (e.g. `https://your-site.netlify.app`) used by API routes to verify Netlify Identity JWTs against `/.netlify/identity/user`. |
| `NEXT_PUBLIC_NETLIFY_SITE_URL` | No | Optional site URL passed to `netlify-identity-widget` (useful for local testing against a Netlify Identity instance). |
| `NETLIFY_ALLOWED_EMAILS` | No | Optional comma-separated allowlist of email addresses allowed to commit edits. |
| `NETLIFY_REQUIRED_ROLE` | No | Optional Netlify Identity role (e.g. `editor` or `admin`) required to commit edits. |
| `DATA_BACKEND` | No | Explicitly force `mongodb` or `seed` (auto-detected from `MONGODB_URI` by default). |

**Important security setup in Netlify Identity:**
- Enable **Netlify Identity** on your site and set registration to **Invite only**.
- In MongoDB mode, unauthenticated visitors have full read and client-side translation access (`readOnly: true`), while all mutating API endpoints return `401 Unauthorized` (or `403 Forbidden` if failing `NETLIFY_ALLOWED_EMAILS` / `NETLIFY_REQUIRED_ROLE`).

## MongoDB ↔ GitHub Seed JSON Sync

Synchronize between MongoDB and `data/seed/*.seed.json` using the standalone sync scripts:

```sh
# Import data/seed/*.seed.json -> MongoDB (replaces collections)
MONGODB_URI="mongodb+srv://..." npm run mongo:import
# Preview diff only:
MONGODB_URI="mongodb+srv://..." npm run mongo:import -- --dry-run

# Export MongoDB -> canonical data/seed/*.seed.json
MONGODB_URI="mongodb+srv://..." npm run mongo:export
# Preview diff only:
MONGODB_URI="mongodb+srv://..." npm run mongo:export -- --dry-run
```

### Automated Scheduled Backup (GitHub Actions)

[.github/workflows/sync-mongo-seeds.yml](.github/workflows/sync-mongo-seeds.yml) runs daily at `06:00 UTC` (and on manual `workflow_dispatch` for either `export` or `import`, with an optional `dry_run` toggle).

To enable it, add a **`MONGODB_URI`** repository secret (and optionally a `MONGODB_DB` repository variable if not using `conlang_workbench`). When `MONGODB_URI` is not configured, the workflow logs a notice and exits cleanly without failing.

## Rule Semantics

- **Cypher rules** are applied in priority tiers: `prefix` and `suffix` match edges, equal-priority `char_map` rules apply simultaneously in a single left-to-right pass, and `sound_change` applies a JavaScript regular expression globally.
- **Orthography rules**: context expressions match the end of the preceding or the start of the following **phonemic** text. Priority breaks encoding ties before sequence length; decoding reports distinct readings.
- **JSON Studio**: validates any of the 5 domains (`lexicon`, `orthoRules`, `cypherRules`, `grammar`, `corpus`) live in the browser with Monaco + Zod + Regex checks and supports downloading canonical `*.seed.json` snapshots.
