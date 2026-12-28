import type { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { z, ZodError } from 'zod';
import { evaluateAuth, type VerifyNetlifyJwt } from '../auth/netlify.js';
import {
  addCorpusEntry,
  deleteCorpusEntry,
  listCorpusEntries,
  updateCorpusEntry
} from '../core/corpus.js';
import {
  createCypherRule,
  deleteCypherRule,
  generateForm,
  listCypherRules,
  updateCypherRule
} from '../core/cypher.js';
import { getGrammarSpec, saveGrammarSpec } from '../core/grammar.js';
import {
  countLexiconEntries,
  createLexiconEntry,
  deleteLexiconEntry,
  listLexiconEntries,
  updateLexiconEntry
} from '../core/lexicon.js';
import {
  checkLexiconConsistency,
  createOrthoRule,
  decode,
  deleteOrthoRule,
  encode,
  encodeFast,
  listOrthoRules,
  updateOrthoRule
} from '../core/orthography.js';
import {
  defaultSeedDir,
  ensureBootstrappedDatabase,
  getSeedSyncStatus,
  persistSeeds,
  seedDatabase
} from '../core/seeds.js';
import {
  CorpusEntrySchema,
  CypherRuleSchema,
  GrammarSpecSchema,
  LexiconEntrySchema,
  OrthoRuleSchema
} from '../core/types.js';
import type { MongoStoreDriver } from '../db/mongo.js';
import { getRepositoryContext, type BackendKind } from '../db/repository.js';
import { translateGlossesToConlang, translateSentence, type MoodOption } from '../engine/translator.js';

export type ApiRequestContext = {
  method: string;
  url: URL;
  headers: { get(name: string): string | null };
  readJson: () => Promise<any>;
};

export type ApiResponsePayload = {
  status: number;
  body: unknown;
};

export type ApiServiceOptions = {
  db?: DatabaseSync;
  backend?: BackendKind;
  mongoDriver?: MongoStoreDriver;
  readOnly?: boolean;
  seedDir?: string;
  token?: string;
  netlifySiteUrl?: string;
  netlifyIdentityEnabled?: boolean;
  verifyJwt?: VerifyNetlifyJwt;
  autoBootstrap?: boolean;
};

class HttpError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

function parseId(value: string): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new HttpError(400, `Invalid id: ${value}`);
  }
  return id;
}

function computeJsonSyntaxLocation(content: string, message: string): { line: number; column: number } {
  const posMatch = /position\s+(\d+)/i.exec(message);
  if (!posMatch) return { line: 1, column: 1 };
  const pos = Number(posMatch[1]);
  const slice = content.slice(0, pos);
  const lines = slice.split('\n');
  return { line: lines.length, column: lines[lines.length - 1].length + 1 };
}

export type JsonValidationDomain = 'lexicon' | 'orthoRules' | 'cypherRules' | 'grammar' | 'corpus';

export function validateJsonPayload(domain: JsonValidationDomain, content: string): {
  valid: boolean;
  count: number;
  errors: { path: string; message: string; line: number; column: number }[];
  parsed?: unknown;
} {
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch (error) {
    const msg = (error as Error).message;
    const loc = computeJsonSyntaxLocation(content, msg);
    return {
      valid: false,
      count: 0,
      errors: [{ path: '$', message: msg, line: loc.line, column: loc.column }]
    };
  }

  const schemaMap: Record<JsonValidationDomain, z.ZodTypeAny> = {
    lexicon: z.array(LexiconEntrySchema),
    orthoRules: z.array(OrthoRuleSchema),
    cypherRules: z.array(CypherRuleSchema),
    grammar: GrammarSpecSchema,
    corpus: z.array(CorpusEntrySchema)
  };

  const result = schemaMap[domain].safeParse(raw);
  if (!result.success) {
    return {
      valid: false,
      count: 0,
      errors: result.error.issues.map(issue => ({
        path: issue.path.map(String).join('.') || '$',
        message: issue.message,
        line: 1,
        column: 1
      }))
    };
  }

  const count = Array.isArray(result.data) ? result.data.length : 1;
  return {
    valid: true,
    count,
    errors: [],
    parsed: result.data
  };
}

function applyJsonDomain(domain: JsonValidationDomain, parsed: unknown, db: DatabaseSync): number {
  db.exec('BEGIN');
  try {
    let count = 0;
    if (domain === 'grammar') {
      saveGrammarSpec(parsed as z.infer<typeof GrammarSpecSchema>, db);
      count = 1;
    } else if (domain === 'lexicon') {
      const items = parsed as z.input<typeof LexiconEntrySchema>[];
      db.exec('DELETE FROM lexicon;');
      const stmt = db.prepare(`INSERT INTO lexicon (gloss, phonemic, script_form, pos, is_override, source, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?)`);
      for (const item of items) {
        const e = LexiconEntrySchema.parse(item);
        stmt.run(e.gloss, e.phonemic, e.scriptForm ?? null, e.pos, Number(e.isOverride ?? true), e.source ?? 'manual', e.notes ?? null);
        count += 1;
      }
    } else if (domain === 'orthoRules') {
      const items = parsed as z.input<typeof OrthoRuleSchema>[];
      db.exec('DELETE FROM ortho_rules;');
      const stmt = db.prepare(`INSERT INTO ortho_rules (phonemic_seq, script_seq, context_left, context_right, priority, direction, glyph_url)
        VALUES (?, ?, ?, ?, ?, ?, ?)`);
      for (const item of items) {
        const r = OrthoRuleSchema.parse(item);
        stmt.run(r.phonemicSeq, r.scriptSeq, r.contextLeft ?? null, r.contextRight ?? null, r.priority, r.direction, r.glyphUrl ?? null);
        count += 1;
      }
    } else if (domain === 'cypherRules') {
      const items = parsed as z.input<typeof CypherRuleSchema>[];
      db.exec('DELETE FROM cypher_rules;');
      const stmt = db.prepare(`INSERT INTO cypher_rules (rule_type, pattern, replacement, priority, enabled, notes)
        VALUES (?, ?, ?, ?, ?, ?)`);
      for (const item of items) {
        const r = CypherRuleSchema.parse(item);
        stmt.run(r.ruleType, r.pattern, r.replacement, r.priority, Number(r.enabled), r.notes ?? null);
        count += 1;
      }
    } else if (domain === 'corpus') {
      const items = parsed as z.input<typeof CorpusEntrySchema>[];
      db.exec('DELETE FROM corpus;');
      for (const item of items) {
        addCorpusEntry(item, db);
        count += 1;
      }
    }
    db.exec('COMMIT');
    return count;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export async function handleApiRequest(
  req: ApiRequestContext,
  options: ApiServiceOptions = {}
): Promise<ApiResponsePayload> {
  const seedDir = options.seedDir ?? defaultSeedDir;

  try {
    const repo = await getRepositoryContext({
      backend: options.backend,
      db: options.db,
      mongoDriver: options.mongoDriver,
      readOnly: options.readOnly
    });
    const db = repo.db;

    if (repo.backend === 'sqlite' && options.autoBootstrap !== false) {
      ensureBootstrappedDatabase(db, seedDir);
    }

    const method = req.method.toUpperCase();
    const path = req.url.pathname;

    const auth = await evaluateAuth(req.headers, {
      configuredToken: options.token,
      netlifySiteUrl: options.netlifySiteUrl,
      netlifyIdentityEnabled: options.netlifyIdentityEnabled,
      verifyJwt: options.verifyJwt
    });

    const requireWritableAndAuth = () => {
      if (repo.readOnly) {
        throw new HttpError(403, 'Public production database is read-only; author locally in SQLite and run npm run sync:mongo');
      }
      if (auth.authRequired && !auth.authenticated) {
        throw new HttpError(401, 'Unauthorized: valid CONLANG_TOKEN or Netlify Identity sign-in required for write operations');
      }
    };

    if (method === 'GET' && path === '/api/meta') {
      return {
        status: 200,
        body: {
          name: 'Conlang Workbench',
          backend: repo.backend,
          readOnly: repo.readOnly,
          syncedAt: repo.syncedAt,
          netlifyIdentityEnabled: auth.netlifyIdentityEnabled,
          authRequired: auth.authRequired,
          authenticated: auth.authenticated,
          user: auth.user
        }
      };
    }

    // Live JSON validation (stateless)
    if (method === 'POST' && path === '/api/validate-json') {
      const body = await req.readJson();
      const domain = String(body.domain ?? '') as JsonValidationDomain;
      if (!['lexicon', 'orthoRules', 'cypherRules', 'grammar', 'corpus'].includes(domain)) {
        throw new HttpError(400, `Unsupported domain: ${domain}`);
      }
      if (typeof body.content !== 'string') {
        throw new HttpError(400, 'Expected "content" JSON string');
      }
      const result = validateJsonPayload(domain, body.content);
      return { status: 200, body: { valid: result.valid, count: result.count, errors: result.errors } };
    }

    // Bulk apply validated JSON to a domain
    if (method === 'PUT' && path === '/api/import-json') {
      requireWritableAndAuth();
      const body = await req.readJson();
      const domain = String(body.domain ?? '') as JsonValidationDomain;
      if (!['lexicon', 'orthoRules', 'cypherRules', 'grammar', 'corpus'].includes(domain)) {
        throw new HttpError(400, `Unsupported domain: ${domain}`);
      }
      if (typeof body.content !== 'string') {
        throw new HttpError(400, 'Expected "content" JSON string');
      }
      const validation = validateJsonPayload(domain, body.content);
      if (!validation.valid) {
        return { status: 400, body: { error: validation.errors[0]?.message ?? 'Invalid JSON', errors: validation.errors } };
      }
      const applied = applyJsonDomain(domain, validation.parsed, db);
      return {
        status: 200,
        body: { domain, applied, status: getSeedSyncStatus({ db, seedDir }) }
      };
    }

    // Seeds & persistence lifecycle
    if (path === '/api/seeds/status' && method === 'GET') {
      if (repo.backend === 'mongodb') {
        return {
          status: 200,
          body: {
            inSync: true,
            domains: {
              lexicon: { dbCount: countLexiconEntries({}, db), seedCount: countLexiconEntries({}, db), added: 0, removed: 0, inSync: true },
              orthoRules: { dbCount: listOrthoRules(db).length, seedCount: listOrthoRules(db).length, added: 0, removed: 0, inSync: true },
              cypherRules: { dbCount: listCypherRules(db).length, seedCount: listCypherRules(db).length, added: 0, removed: 0, inSync: true },
              grammar: { dbCount: 1, seedCount: 1, added: 0, removed: 0, inSync: true },
              corpus: { dbCount: listCorpusEntries(db).length, seedCount: listCorpusEntries(db).length, added: 0, removed: 0, inSync: true }
            }
          }
        };
      }
      return { status: 200, body: getSeedSyncStatus({ db, seedDir }) };
    }
    if (path === '/api/seeds/persist' && method === 'POST') {
      requireWritableAndAuth();
      const result = persistSeeds({ db, seedDir });
      return { status: 200, body: { ...result, status: getSeedSyncStatus({ db, seedDir }) } };
    }
    if (path === '/api/seeds/reset' && method === 'POST') {
      requireWritableAndAuth();
      const result = seedDatabase({ db, seedDir, reset: true });
      return { status: 200, body: { ...result, status: getSeedSyncStatus({ db, seedDir }) } };
    }
    if (path === '/api/seeds/seed' && method === 'POST') {
      requireWritableAndAuth();
      const result = seedDatabase({ db, seedDir, reset: false });
      return { status: 200, body: { ...result, status: getSeedSyncStatus({ db, seedDir }) } };
    }

    // Stateless previews & diagnostics
    if (path === '/api/translate/live' && method === 'POST') {
      const body = await req.readJson();
      if (typeof body.text !== 'string') throw new HttpError(400, 'Expected "text" string');
      const allowedMoods = new Set(['auto', 'declarative', 'interrogative', 'subjunctive']);
      const mood: MoodOption = typeof body.mood === 'string' && allowedMoods.has(body.mood)
        ? (body.mood as MoodOption)
        : 'auto';
      return { status: 200, body: translateSentence(body.text, { mood }, db) };
    }
    if (path === '/api/translate' && method === 'POST') {
      const body = await req.readJson();
      const glosses = Array.isArray(body.glosses)
        ? body.glosses.map((g: unknown) => String(g))
        : typeof body.text === 'string'
          ? body.text.trim().split(/\s+/).filter(Boolean)
          : null;
      if (!glosses) throw new HttpError(400, 'Expected "glosses" array or "text" string');
      return { status: 200, body: translateGlossesToConlang(glosses, db) };
    }
    if (path === '/api/ortho/encode' && method === 'POST') {
      const body = await req.readJson();
      if (typeof body.text !== 'string') throw new HttpError(400, 'Expected "text" string');
      return { status: 200, body: encode(body.text, db) };
    }
    if (path === '/api/ortho/decode' && method === 'POST') {
      const body = await req.readJson();
      if (typeof body.text !== 'string') throw new HttpError(400, 'Expected "text" string');
      return { status: 200, body: decode(body.text, db) };
    }
    if (path === '/api/cypher/preview' && method === 'POST') {
      const body = await req.readJson();
      if (typeof body.input !== 'string') throw new HttpError(400, 'Expected "input" string');
      return {
        status: 200,
        body: {
          input: body.input,
          output: generateForm(body.input, typeof body.pos === 'string' ? body.pos : undefined, db)
        }
      };
    }
    if (path === '/api/check' && method === 'GET') {
      return { status: 200, body: checkLexiconConsistency(db) };
    }

    // Lexicon CRUD (fast batch encoding; supports optional pagination + sorting + status filter)
    if (path === '/api/lexicon') {
      if (method === 'GET') {
        const search = req.url.searchParams.get('search') ?? undefined;
        const pos = req.url.searchParams.get('pos') ?? undefined;
        const statusParam = req.url.searchParams.get('status') ?? 'all';
        const status = (statusParam === 'manual' || statusParam === 'backfilled') ? statusParam : 'all';
        const sortByRaw = req.url.searchParams.get('sortBy') ?? 'gloss';
        const sortBy = (['gloss', 'phonemic', 'pos', 'source', 'notes', 'id'].includes(sortByRaw) ? sortByRaw : 'gloss') as 'gloss' | 'phonemic' | 'pos' | 'source' | 'notes' | 'id';
        const sortDir = req.url.searchParams.get('sortDir') === 'desc' ? 'desc' : 'asc';
        const pageParam = req.url.searchParams.get('page');
        const pageSizeParam = req.url.searchParams.get('pageSize');
        const orthoRules = listOrthoRules(db);

        const isPaginated = pageParam !== null || pageSizeParam !== null;
        const page = isPaginated ? Math.max(1, Number(pageParam ?? 1)) : undefined;
        const pageSize = isPaginated ? Math.max(1, Math.min(500, Number(pageSizeParam ?? 50))) : undefined;

        const entries = listLexiconEntries({ search, pos, status, sortBy, sortDir, page, pageSize }, db).map(entry => ({
          ...entry,
          computedScript: entry.scriptForm ?? encodeFast(entry.phonemic, orthoRules),
          orthoWarnings: [] as string[]
        }));

        if (isPaginated) {
          const total = countLexiconEntries({ search, pos, status }, db);
          const posRows = db.prepare('SELECT DISTINCT pos FROM lexicon ORDER BY LOWER(pos)').all() as { pos: string }[];
          const manualCount = countLexiconEntries({ status: 'manual' }, db);
          const backfilledCount = countLexiconEntries({ status: 'backfilled' }, db);
          return {
            status: 200,
            body: {
              items: entries,
              total,
              page,
              pageSize,
              posOptions: posRows.map(r => r.pos),
              counts: {
                all: manualCount + backfilledCount,
                manual: manualCount,
                backfilled: backfilledCount
              }
            }
          };
        }

        return { status: 200, body: entries };
      }
      if (method === 'POST') {
        requireWritableAndAuth();
        const body = await req.readJson();
        const id = createLexiconEntry(body, db);
        return { status: 201, body: { id } };
      }
    }
    const lexMatch = /^\/api\/lexicon\/([^/]+)$/.exec(path);
    if (lexMatch) {
      const id = parseId(lexMatch[1]);
      if (method === 'PUT') {
        requireWritableAndAuth();
        const body = await req.readJson();
        if (!updateLexiconEntry(id, body, db)) throw new HttpError(404, 'Lexicon entry not found');
        return { status: 200, body: { id } };
      }
      if (method === 'DELETE') {
        requireWritableAndAuth();
        if (!deleteLexiconEntry(id, db)) throw new HttpError(404, 'Lexicon entry not found');
        return { status: 200, body: { deleted: true, id } };
      }
    }

    // Orthography rules CRUD
    if (path === '/api/ortho-rules') {
      if (method === 'GET') return { status: 200, body: listOrthoRules(db) };
      if (method === 'POST') {
        requireWritableAndAuth();
        const body = await req.readJson();
        const id = createOrthoRule(body, db);
        return { status: 201, body: { id } };
      }
    }
    const orthoMatch = /^\/api\/ortho-rules\/([^/]+)$/.exec(path);
    if (orthoMatch) {
      const id = parseId(orthoMatch[1]);
      if (method === 'PUT') {
        requireWritableAndAuth();
        const body = await req.readJson();
        if (!updateOrthoRule(id, body, db)) throw new HttpError(404, 'Orthography rule not found');
        return { status: 200, body: { id } };
      }
      if (method === 'DELETE') {
        requireWritableAndAuth();
        if (!deleteOrthoRule(id, db)) throw new HttpError(404, 'Orthography rule not found');
        return { status: 200, body: { deleted: true, id } };
      }
    }

    // Cypher rules CRUD
    if (path === '/api/cypher-rules') {
      if (method === 'GET') return { status: 200, body: listCypherRules(db) };
      if (method === 'POST') {
        requireWritableAndAuth();
        const body = await req.readJson();
        const id = createCypherRule(body, db);
        return { status: 201, body: { id } };
      }
    }
    const cypherMatch = /^\/api\/cypher-rules\/([^/]+)$/.exec(path);
    if (cypherMatch) {
      const id = parseId(cypherMatch[1]);
      if (method === 'PUT') {
        requireWritableAndAuth();
        const body = await req.readJson();
        if (!updateCypherRule(id, body, db)) throw new HttpError(404, 'Cypher rule not found');
        return { status: 200, body: { id } };
      }
      if (method === 'DELETE') {
        requireWritableAndAuth();
        if (!deleteCypherRule(id, db)) throw new HttpError(404, 'Cypher rule not found');
        return { status: 200, body: { deleted: true, id } };
      }
    }

    // Grammar
    if (path === '/api/grammar') {
      if (method === 'GET') {
        return { status: 200, body: getGrammarSpec(db, resolve(seedDir, 'grammar.seed.json')) };
      }
      if (method === 'PUT') {
        requireWritableAndAuth();
        const body = await req.readJson();
        return { status: 200, body: saveGrammarSpec(body, db) };
      }
    }

    // Corpus CRUD
    if (path === '/api/corpus') {
      if (method === 'GET') return { status: 200, body: listCorpusEntries(db) };
      if (method === 'POST') {
        requireWritableAndAuth();
        const body = await req.readJson();
        const id = addCorpusEntry(body, db);
        return { status: 201, body: { id } };
      }
    }
    const corpusMatch = /^\/api\/corpus\/([^/]+)$/.exec(path);
    if (corpusMatch) {
      const id = parseId(corpusMatch[1]);
      if (method === 'PUT') {
        requireWritableAndAuth();
        const body = await req.readJson();
        if (!updateCorpusEntry(id, body, db)) throw new HttpError(404, 'Corpus entry not found');
        return { status: 200, body: { id } };
      }
      if (method === 'DELETE') {
        requireWritableAndAuth();
        if (!deleteCorpusEntry(id, db)) throw new HttpError(404, 'Corpus entry not found');
        return { status: 200, body: { deleted: true, id } };
      }
    }

    throw new HttpError(404, `Not found: ${method} ${path}`);
  } catch (error) {
    if (error instanceof HttpError) {
      return { status: error.status, body: { error: error.message } };
    }
    if (error instanceof ZodError) {
      return {
        status: 400,
        body: {
          error: error.issues.map(i => `${i.path.join('.') || 'input'}: ${i.message}`).join('; '),
          issues: error.issues
        }
      };
    }
    console.error(error);
    return { status: 500, body: { error: 'Internal server error' } };
  }
}
