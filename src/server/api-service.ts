import { ZodError } from 'zod';
import { evaluateAuth, type VerifyNetlifyJwt } from '../auth/netlify.js';
import { listCorpusEntries } from '../core/corpus.js';
import { generateForm, listCypherRules } from '../core/cypher.js';
import { getGrammarSpec } from '../core/grammar.js';
import { countLexiconEntries, listLexiconEntries } from '../core/lexicon.js';
import {
  checkLexiconConsistency,
  decode,
  encode,
  encodeFast,
  listOrthoRules
} from '../core/orthography.js';
import type { ConlangStore } from '../core/store.js';
import { validateJsonPayload, type JsonValidationDomain } from '../core/validation.js';
import type { MongoStoreDriver } from '../db/mongo.js';
import { getRepository, type BackendKind, type Repository } from '../db/repository.js';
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
  store?: ConlangStore;
  repository?: Repository;
  backend?: BackendKind;
  mongoDriver?: MongoStoreDriver;
  readOnly?: boolean;
  seedDir?: string;
  authRequired?: boolean;
  netlifySiteUrl?: string;
  netlifyIdentityEnabled?: boolean;
  allowedEmails?: string[];
  requiredRole?: string;
  verifyJwt?: VerifyNetlifyJwt;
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

function isValidJsonDomain(value: string): value is JsonValidationDomain {
  return ['lexicon', 'orthoRules', 'cypherRules', 'grammar', 'corpus'].includes(value);
}

function buildLexiconWithScript(store: ConlangStore, filter: Parameters<typeof listLexiconEntries>[0] = {}) {
  const orthoRules = listOrthoRules(store);
  return listLexiconEntries(filter, store).map(entry => ({
    ...entry,
    computedScript: entry.scriptForm ?? encodeFast(entry.phonemic, orthoRules),
    orthoWarnings: [] as string[]
  }));
}

export async function handleApiRequest(
  req: ApiRequestContext,
  options: ApiServiceOptions = {}
): Promise<ApiResponsePayload> {
  try {
    const repo = getRepository({
      repository: options.repository,
      backend: options.backend,
      store: options.store,
      mongoDriver: options.mongoDriver,
      seedDir: options.seedDir
    });
    const { store, syncedAt } = await repo.getState();

    const method = req.method.toUpperCase();
    const path = req.url.pathname;

    const auth = await evaluateAuth(req.headers, {
      backend: repo.backend,
      authRequired: options.authRequired,
      netlifySiteUrl: options.netlifySiteUrl,
      netlifyIdentityEnabled: options.netlifyIdentityEnabled,
      allowedEmails: options.allowedEmails,
      requiredRole: options.requiredRole,
      verifyJwt: options.verifyJwt
    });

    const effectiveReadOnly = Boolean(options.readOnly) || (auth.authRequired && !auth.authorized);

    const meta = {
      name: 'Conlang Workbench',
      backend: repo.backend,
      readOnly: effectiveReadOnly,
      syncedAt,
      netlifyIdentityEnabled: auth.netlifyIdentityEnabled,
      authRequired: auth.authRequired,
      authenticated: auth.authenticated,
      authorized: auth.authorized,
      user: auth.user
    };

    const requireWritableAndAuth = () => {
      if (options.readOnly) {
        throw new HttpError(403, 'Workbench is configured in read-only mode');
      }
      if (auth.authRequired && !auth.authenticated) {
        throw new HttpError(401, 'Unauthorized: Netlify Identity sign-in required to commit changes');
      }
      if (auth.authRequired && !auth.authorized) {
        throw new HttpError(403, 'Forbidden: your Netlify Identity user is not authorized to edit');
      }
    };

    if (method === 'GET' && path === '/api/meta') {
      return { status: 200, body: meta };
    }

    if (method === 'GET' && path === '/api/bootstrap') {
      return {
        status: 200,
        body: {
          meta,
          lexicon: buildLexiconWithScript(store),
          orthoRules: listOrthoRules(store),
          cypherRules: listCypherRules(store),
          grammar: getGrammarSpec(store),
          corpus: listCorpusEntries(store)
        }
      };
    }

    // Live JSON validation (stateless)
    if (method === 'POST' && path === '/api/validate-json') {
      const body = await req.readJson();
      const domain = String(body.domain ?? '');
      if (!isValidJsonDomain(domain)) {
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
      const domain = String(body.domain ?? '');
      if (!isValidJsonDomain(domain)) {
        throw new HttpError(400, `Unsupported domain: ${domain}`);
      }
      if (typeof body.content !== 'string') {
        throw new HttpError(400, 'Expected "content" JSON string');
      }
      const validation = validateJsonPayload(domain, body.content);
      if (!validation.valid) {
        return { status: 400, body: { error: validation.errors[0]?.message ?? 'Invalid JSON', errors: validation.errors } };
      }
      const applied = await repo.replaceDomain(domain, validation.parsed);
      return { status: 200, body: { domain, applied } };
    }

    // Stateless previews & diagnostics
    if (path === '/api/translate/live' && method === 'POST') {
      const body = await req.readJson();
      if (typeof body.text !== 'string') throw new HttpError(400, 'Expected "text" string');
      const allowedMoods = new Set(['auto', 'declarative', 'interrogative', 'subjunctive']);
      const mood: MoodOption = typeof body.mood === 'string' && allowedMoods.has(body.mood)
        ? (body.mood as MoodOption)
        : 'auto';
      return { status: 200, body: translateSentence(body.text, { mood }, store) };
    }
    if (path === '/api/translate' && method === 'POST') {
      const body = await req.readJson();
      const glosses = Array.isArray(body.glosses)
        ? body.glosses.map((g: unknown) => String(g))
        : typeof body.text === 'string'
          ? body.text.trim().split(/\s+/).filter(Boolean)
          : null;
      if (!glosses) throw new HttpError(400, 'Expected "glosses" array or "text" string');
      return { status: 200, body: translateGlossesToConlang(glosses, store) };
    }
    if (path === '/api/ortho/encode' && method === 'POST') {
      const body = await req.readJson();
      if (typeof body.text !== 'string') throw new HttpError(400, 'Expected "text" string');
      return { status: 200, body: encode(body.text, store) };
    }
    if (path === '/api/ortho/decode' && method === 'POST') {
      const body = await req.readJson();
      if (typeof body.text !== 'string') throw new HttpError(400, 'Expected "text" string');
      return { status: 200, body: decode(body.text, store) };
    }
    if (path === '/api/cypher/preview' && method === 'POST') {
      const body = await req.readJson();
      if (typeof body.input !== 'string') throw new HttpError(400, 'Expected "input" string');
      return {
        status: 200,
        body: {
          input: body.input,
          output: generateForm(body.input, typeof body.pos === 'string' ? body.pos : undefined, store)
        }
      };
    }
    if (path === '/api/check' && method === 'GET') {
      return { status: 200, body: checkLexiconConsistency(store) };
    }

    // Lexicon CRUD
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

        const isPaginated = pageParam !== null || pageSizeParam !== null;
        const page = isPaginated ? Math.max(1, Number(pageParam ?? 1)) : undefined;
        const pageSize = isPaginated ? Math.max(1, Math.min(500, Number(pageSizeParam ?? 50))) : undefined;

        const entries = buildLexiconWithScript(store, { search, pos, status, sortBy, sortDir, page, pageSize });

        if (isPaginated) {
          const total = countLexiconEntries({ search, pos, status }, store);
          const posOptions = [...new Set(store.lexicon.map(r => r.pos))].sort((a, b) =>
            a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0
          );
          const manualCount = countLexiconEntries({ status: 'manual' }, store);
          const backfilledCount = countLexiconEntries({ status: 'backfilled' }, store);
          return {
            status: 200,
            body: {
              items: entries,
              total,
              page,
              pageSize,
              posOptions,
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
        const id = await repo.createLexicon(body);
        return { status: 201, body: { id } };
      }
    }
    const lexMatch = /^\/api\/lexicon\/([^/]+)$/.exec(path);
    if (lexMatch) {
      const id = parseId(lexMatch[1]);
      if (method === 'PUT') {
        requireWritableAndAuth();
        const body = await req.readJson();
        if (!(await repo.updateLexicon(id, body))) throw new HttpError(404, 'Lexicon entry not found');
        return { status: 200, body: { id } };
      }
      if (method === 'DELETE') {
        requireWritableAndAuth();
        if (!(await repo.deleteLexicon(id))) throw new HttpError(404, 'Lexicon entry not found');
        return { status: 200, body: { deleted: true, id } };
      }
    }

    // Orthography rules CRUD
    if (path === '/api/ortho-rules') {
      if (method === 'GET') return { status: 200, body: listOrthoRules(store) };
      if (method === 'POST') {
        requireWritableAndAuth();
        const body = await req.readJson();
        const id = await repo.createOrthoRule(body);
        return { status: 201, body: { id } };
      }
    }
    const orthoMatch = /^\/api\/ortho-rules\/([^/]+)$/.exec(path);
    if (orthoMatch) {
      const id = parseId(orthoMatch[1]);
      if (method === 'PUT') {
        requireWritableAndAuth();
        const body = await req.readJson();
        if (!(await repo.updateOrthoRule(id, body))) throw new HttpError(404, 'Orthography rule not found');
        return { status: 200, body: { id } };
      }
      if (method === 'DELETE') {
        requireWritableAndAuth();
        if (!(await repo.deleteOrthoRule(id))) throw new HttpError(404, 'Orthography rule not found');
        return { status: 200, body: { deleted: true, id } };
      }
    }

    // Cypher rules CRUD
    if (path === '/api/cypher-rules') {
      if (method === 'GET') return { status: 200, body: listCypherRules(store) };
      if (method === 'POST') {
        requireWritableAndAuth();
        const body = await req.readJson();
        const id = await repo.createCypherRule(body);
        return { status: 201, body: { id } };
      }
    }
    const cypherMatch = /^\/api\/cypher-rules\/([^/]+)$/.exec(path);
    if (cypherMatch) {
      const id = parseId(cypherMatch[1]);
      if (method === 'PUT') {
        requireWritableAndAuth();
        const body = await req.readJson();
        if (!(await repo.updateCypherRule(id, body))) throw new HttpError(404, 'Cypher rule not found');
        return { status: 200, body: { id } };
      }
      if (method === 'DELETE') {
        requireWritableAndAuth();
        if (!(await repo.deleteCypherRule(id))) throw new HttpError(404, 'Cypher rule not found');
        return { status: 200, body: { deleted: true, id } };
      }
    }

    // Grammar
    if (path === '/api/grammar') {
      if (method === 'GET') {
        return { status: 200, body: getGrammarSpec(store) };
      }
      if (method === 'PUT') {
        requireWritableAndAuth();
        const body = await req.readJson();
        return { status: 200, body: await repo.saveGrammar(body) };
      }
    }

    // Corpus CRUD
    if (path === '/api/corpus') {
      if (method === 'GET') return { status: 200, body: listCorpusEntries(store) };
      if (method === 'POST') {
        requireWritableAndAuth();
        const body = await req.readJson();
        const id = await repo.addCorpus(body);
        return { status: 201, body: { id } };
      }
    }
    const corpusMatch = /^\/api\/corpus\/([^/]+)$/.exec(path);
    if (corpusMatch) {
      const id = parseId(corpusMatch[1]);
      if (method === 'PUT') {
        requireWritableAndAuth();
        const body = await req.readJson();
        if (!(await repo.updateCorpus(id, body))) throw new HttpError(404, 'Corpus entry not found');
        return { status: 200, body: { id } };
      }
      if (method === 'DELETE') {
        requireWritableAndAuth();
        if (!(await repo.deleteCorpus(id))) throw new HttpError(404, 'Corpus entry not found');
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
