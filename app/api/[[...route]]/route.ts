import { NextRequest, NextResponse } from 'next/server';
import { handleApiRequest } from '../../../src/server/api-service.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function dispatch(req: NextRequest): Promise<NextResponse> {
  const url = new URL(req.url);
  const result = await handleApiRequest({
    method: req.method,
    url,
    headers: req.headers,
    readJson: async () => {
      const text = await req.text();
      if (!text.trim()) return {};
      if (Buffer.byteLength(text, 'utf8') > 2 * 1024 * 1024) {
        throw new Error('Request body exceeds 2 MB limit');
      }
      return JSON.parse(text);
    }
  });
  return NextResponse.json(result.body, {
    status: result.status,
    headers: { 'Cache-Control': 'no-store' }
  });
}

export async function GET(req: NextRequest) { return dispatch(req); }
export async function POST(req: NextRequest) { return dispatch(req); }
export async function PUT(req: NextRequest) { return dispatch(req); }
export async function DELETE(req: NextRequest) { return dispatch(req); }
