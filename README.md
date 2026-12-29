# Conlang Workbench

A web-first, deterministic constructed language workbench for **Gan**, built with **Next.js 15**, **React 19**, **Fluent UI 2**, **Monaco Editor**, and **MongoDB**.

## Architecture

- **Pure TypeScript core & engine** (`src/core/*`, `src/engine/translator.ts`): no SQLite or native database bindings. All linguistic modules run identically on the server and in the browser.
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
