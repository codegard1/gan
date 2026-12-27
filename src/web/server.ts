import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { ZodError } from 'zod';
import { getDatabase } from '../db/client.js';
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
import { translateGlossesToConlang } from '../engine/translator.js';
import { renderWorkbenchHtml } from './ui.js';

const MAX_BODY_BYTES = 1024 * 1024; // 1 MB

export type WebServerOptions = {
  db?: DatabaseSync;
  seedDir?: string;
  token?: string;
  autoBootstrap?: boolean;
};

class HttpError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function sendHtml(res: ServerResponse, html: string): void {
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(html);
}

function extractToken(req: IncomingMessage): string | null {
  const custom = req.headers['x-conlang-token'];
  if (typeof custom === 'string' && custom.length > 0) return custom;
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    return token.length > 0 ? token : null;
  }
  return null;
}

function tokensMatch(expected: string, provided: string | null): boolean {
  if (!provided) return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

async function readJsonBody(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new HttpError(413, 'Request body exceeds 1 MB limit');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'Invalid JSON body');
  }
}

function parseId(value: string): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new HttpError(400, `Invalid id: ${value}`);
  }
  return id;
}

export function getLanUrls(port: number, host: string): string[] {
  const urls: string[] = [];
  if (host !== '0.0.0.0' && host !== '::') {
    const displayHost = host.includes(':') ? `[${host}]` : host;
    return [`http://${displayHost}:${port}`];
  }
  const interfaces = networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal) {
        urls.push(`http://${info.address}:${port}`);
      }
    }
  }
  return urls;
}

export function createWebServer(options: WebServerOptions = {}): Server {
  const db = options.db ?? getDatabase();
  const seedDir = options.seedDir ?? defaultSeedDir;
  const configuredToken = (options.token ?? process.env.CONLANG_TOKEN ?? '').trim();
  const authRequired = configuredToken.length > 0;

  if (options.autoBootstrap !== false) {
    ensureBootstrappedDatabase(db, seedDir);
  }

  const workbenchHtml = renderWorkbenchHtml();

  return createServer(async (req, res) => {
    try {
      const method = req.method ?? 'GET';
      const url = new URL(req.url ?? '/', 'http://localhost');
      const path = url.pathname;

      if (method === 'GET' && path === '/') {
        return sendHtml(res, workbenchHtml);
      }

      if (method === 'GET' && path === '/api/meta') {
        const authenticated = !authRequired || tokensMatch(configuredToken, extractToken(req));
        return sendJson(res, 200, {
          name: 'Conlang Workbench',
          authRequired,
          authenticated
        });
      }

      const requireWriteAuth = () => {
        if (authRequired && !tokensMatch(configuredToken, extractToken(req))) {
          throw new HttpError(401, 'Unauthorized: valid CONLANG_TOKEN required for write operations');
        }
      };

      // Seeds & persistence lifecycle
      if (path === '/api/seeds/status' && method === 'GET') {
        return sendJson(res, 200, getSeedSyncStatus({ db, seedDir }));
      }
      if (path === '/api/seeds/persist' && method === 'POST') {
        requireWriteAuth();
        const result = persistSeeds({ db, seedDir });
        return sendJson(res, 200, { ...result, status: getSeedSyncStatus({ db, seedDir }) });
      }
      if (path === '/api/seeds/reset' && method === 'POST') {
        requireWriteAuth();
        const result = seedDatabase({ db, seedDir, reset: true });
        return sendJson(res, 200, { ...result, status: getSeedSyncStatus({ db, seedDir }) });
      }
      if (path === '/api/seeds/seed' && method === 'POST') {
        requireWriteAuth();
        const result = seedDatabase({ db, seedDir, reset: false });
        return sendJson(res, 200, { ...result, status: getSeedSyncStatus({ db, seedDir }) });
      }

      // Stateless previews & diagnostics (open even when authRequired is true)
      if (path === '/api/translate' && method === 'POST') {
        const body = await readJsonBody(req);
        const glosses = Array.isArray(body.glosses)
          ? body.glosses.map((g: unknown) => String(g))
          : typeof body.text === 'string'
            ? body.text.trim().split(/\s+/).filter(Boolean)
            : null;
        if (!glosses) throw new HttpError(400, 'Expected "glosses" array or "text" string');
        return sendJson(res, 200, translateGlossesToConlang(glosses, db));
      }
      if (path === '/api/ortho/encode' && method === 'POST') {
        const body = await readJsonBody(req);
        if (typeof body.text !== 'string') throw new HttpError(400, 'Expected "text" string');
        return sendJson(res, 200, encode(body.text, db));
      }
      if (path === '/api/ortho/decode' && method === 'POST') {
        const body = await readJsonBody(req);
        if (typeof body.text !== 'string') throw new HttpError(400, 'Expected "text" string');
        return sendJson(res, 200, decode(body.text, db));
      }
      if (path === '/api/cypher/preview' && method === 'POST') {
        const body = await readJsonBody(req);
        if (typeof body.input !== 'string') throw new HttpError(400, 'Expected "input" string');
        return sendJson(res, 200, {
          input: body.input,
          output: generateForm(body.input, typeof body.pos === 'string' ? body.pos : undefined, db)
        });
      }
      if (path === '/api/check' && method === 'GET') {
        return sendJson(res, 200, checkLexiconConsistency(db));
      }

      // Lexicon CRUD
      if (path === '/api/lexicon') {
        if (method === 'GET') {
          const search = url.searchParams.get('search') ?? undefined;
          const pos = url.searchParams.get('pos') ?? undefined;
          const entries = listLexiconEntries({ search, pos }, db).map(entry => {
            const encoded = encode(entry.phonemic, db);
            return {
              ...entry,
              computedScript: entry.scriptForm ?? encoded.script,
              orthoWarnings: entry.scriptForm ? [] : encoded.warnings
            };
          });
          return sendJson(res, 200, entries);
        }
        if (method === 'POST') {
          requireWriteAuth();
          const body = await readJsonBody(req);
          const id = createLexiconEntry(body, db);
          return sendJson(res, 201, { id });
        }
      }
      const lexMatch = /^\/api\/lexicon\/([^/]+)$/.exec(path);
      if (lexMatch) {
        const id = parseId(lexMatch[1]);
        if (method === 'PUT') {
          requireWriteAuth();
          const body = await readJsonBody(req);
          if (!updateLexiconEntry(id, body, db)) throw new HttpError(404, 'Lexicon entry not found');
          return sendJson(res, 200, { id });
        }
        if (method === 'DELETE') {
          requireWriteAuth();
          if (!deleteLexiconEntry(id, db)) throw new HttpError(404, 'Lexicon entry not found');
          return sendJson(res, 200, { deleted: true, id });
        }
      }

      // Orthography rules CRUD
      if (path === '/api/ortho-rules') {
        if (method === 'GET') return sendJson(res, 200, listOrthoRules(db));
        if (method === 'POST') {
          requireWriteAuth();
          const body = await readJsonBody(req);
          const id = createOrthoRule(body, db);
          return sendJson(res, 201, { id });
        }
      }
      const orthoMatch = /^\/api\/ortho-rules\/([^/]+)$/.exec(path);
      if (orthoMatch) {
        const id = parseId(orthoMatch[1]);
        if (method === 'PUT') {
          requireWriteAuth();
          const body = await readJsonBody(req);
          if (!updateOrthoRule(id, body, db)) throw new HttpError(404, 'Orthography rule not found');
          return sendJson(res, 200, { id });
        }
        if (method === 'DELETE') {
          requireWriteAuth();
          if (!deleteOrthoRule(id, db)) throw new HttpError(404, 'Orthography rule not found');
          return sendJson(res, 200, { deleted: true, id });
        }
      }

      // Cypher rules CRUD
      if (path === '/api/cypher-rules') {
        if (method === 'GET') return sendJson(res, 200, listCypherRules(db));
        if (method === 'POST') {
          requireWriteAuth();
          const body = await readJsonBody(req);
          const id = createCypherRule(body, db);
          return sendJson(res, 201, { id });
        }
      }
      const cypherMatch = /^\/api\/cypher-rules\/([^/]+)$/.exec(path);
      if (cypherMatch) {
        const id = parseId(cypherMatch[1]);
        if (method === 'PUT') {
          requireWriteAuth();
          const body = await readJsonBody(req);
          if (!updateCypherRule(id, body, db)) throw new HttpError(404, 'Cypher rule not found');
          return sendJson(res, 200, { id });
        }
        if (method === 'DELETE') {
          requireWriteAuth();
          if (!deleteCypherRule(id, db)) throw new HttpError(404, 'Cypher rule not found');
          return sendJson(res, 200, { deleted: true, id });
        }
      }

      // Grammar
      if (path === '/api/grammar') {
        if (method === 'GET') return sendJson(res, 200, getGrammarSpec(db, resolve(seedDir, 'grammar.seed.json')));
        if (method === 'PUT') {
          requireWriteAuth();
          const body = await readJsonBody(req);
          return sendJson(res, 200, saveGrammarSpec(body, db));
        }
      }

      // Corpus CRUD
      if (path === '/api/corpus') {
        if (method === 'GET') return sendJson(res, 200, listCorpusEntries(db));
        if (method === 'POST') {
          requireWriteAuth();
          const body = await readJsonBody(req);
          const id = addCorpusEntry(body, db);
          return sendJson(res, 201, { id });
        }
      }
      const corpusMatch = /^\/api\/corpus\/([^/]+)$/.exec(path);
      if (corpusMatch) {
        const id = parseId(corpusMatch[1]);
        if (method === 'PUT') {
          requireWriteAuth();
          const body = await readJsonBody(req);
          if (!updateCorpusEntry(id, body, db)) throw new HttpError(404, 'Corpus entry not found');
          return sendJson(res, 200, { id });
        }
        if (method === 'DELETE') {
          requireWriteAuth();
          if (!deleteCorpusEntry(id, db)) throw new HttpError(404, 'Corpus entry not found');
          return sendJson(res, 200, { deleted: true, id });
        }
      }

      throw new HttpError(404, `Not found: ${method} ${path}`);
    } catch (error) {
      if (error instanceof HttpError) {
        return sendJson(res, error.status, { error: error.message });
      }
      if (error instanceof ZodError) {
        return sendJson(res, 400, {
          error: error.issues.map(i => `${i.path.join('.') || 'input'}: ${i.message}`).join('; '),
          issues: error.issues
        });
      }
      console.error(error);
      return sendJson(res, 500, { error: 'Internal server error' });
    }
  });
}

export async function startWebServer(options: WebServerOptions & { host?: string; port?: number } = {}): Promise<{
  server: Server;
  host: string;
  port: number;
  urls: string[];
}> {
  const host = options.host ?? process.env.HOST ?? '0.0.0.0';
  const port = options.port ?? Number(process.env.PORT ?? 3000);
  const server = createWebServer(options);

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(port, host, () => {
      server.removeListener('error', rejectListen);
      resolveListen();
    });
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  const urls = getLanUrls(actualPort, host);

  console.log(`Conlang Workbench listening on ${host}:${actualPort}`);
  console.log(`  Local:   http://localhost:${actualPort}`);
  for (const lanUrl of urls) {
    console.log(`  Network: ${lanUrl}`);
  }
  const hasToken = ((options.token ?? process.env.CONLANG_TOKEN ?? '').trim().length > 0);
  console.log(`  Writes:  ${hasToken ? 'Protected by CONLANG_TOKEN' : 'Open (set CONLANG_TOKEN to protect writes)'}`);

  return { server, host, port: actualPort, urls };
}
