import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import type { DatabaseSync } from 'node:sqlite';
import { handleApiRequest, type ApiServiceOptions } from '../server/api-service.js';
import { renderWorkbenchHtml } from './ui.js';

const MAX_BODY_BYTES = 2 * 1024 * 1024;

export type WebServerOptions = ApiServiceOptions;

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(payload));
}

function sendHtml(res: ServerResponse, html: string): void {
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(html);
}

async function readJsonBody(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw Object.assign(new Error('Request body exceeds 2 MB limit'), { status: 413 });
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

export function getLanUrls(port: number, host: string): string[] {
  if (host !== '0.0.0.0' && host !== '::') {
    const displayHost = host.includes(':') ? `[${host}]` : host;
    return [`http://${displayHost}:${port}`];
  }
  const urls: string[] = [];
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
  const workbenchHtml = renderWorkbenchHtml();

  return createServer(async (req, res) => {
    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', 'http://localhost');

    if (method === 'GET' && url.pathname === '/') {
      return sendHtml(res, workbenchHtml);
    }

    const headerMap = {
      get(name: string): string | null {
        const val = req.headers[name.toLowerCase()];
        if (typeof val === 'string') return val;
        if (Array.isArray(val)) return val[0] ?? null;
        return null;
      }
    };

    const result = await handleApiRequest(
      {
        method,
        url,
        headers: headerMap,
        readJson: () => readJsonBody(req)
      },
      options
    );
    return sendJson(res, result.status, result.body);
  });
}

export async function startWebServer(options: WebServerOptions & { db?: DatabaseSync; host?: string; port?: number } = {}): Promise<{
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
