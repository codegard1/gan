import { generateForm } from './cypher.js';
import type { ConlangStore, StoredLexiconEntry } from './store.js';
import { LexiconEntrySchema, type LexiconEntry, type ResolvedToken } from './types.js';

export type { StoredLexiconEntry } from './store.js';

function compareCodepoint(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function queryLexiconEntry(
  gloss: string,
  store: ConlangStore
): { entry: StoredLexiconEntry; matchedGloss: string } | null {
  const indexes = store.getLexiconIndexes();
  const exact = indexes.exactGloss.get(gloss);
  if (exact && exact.length > 0) {
    return { entry: exact[0], matchedGloss: exact[0].gloss };
  }
  const lower = indexes.lowerGloss.get(gloss.toLowerCase());
  if (lower && lower.length > 0) {
    return { entry: lower[0], matchedGloss: lower[0].gloss };
  }
  return null;
}

export function findEntry(gloss: string, pos: string | undefined, store: ConlangStore): ResolvedToken | undefined {
  const bucket = store.getLexiconIndexes().exactGloss.get(gloss);
  if (!bucket || bucket.length === 0) return undefined;
  const row = pos === undefined ? bucket[0] : bucket.find(entry => entry.pos === pos);
  return row && {
    gloss: row.gloss,
    phonemic: row.phonemic,
    scriptForm: row.scriptForm,
    pos: row.pos,
    source: row.source,
    isOverride: row.isOverride
  };
}

export function resolveWord(gloss: string, pos: string | undefined, store: ConlangStore): ResolvedToken {
  return findEntry(gloss, pos, store) ?? {
    gloss,
    phonemic: generateForm(gloss, pos, store),
    scriptForm: null,
    pos: pos ?? 'unknown',
    source: 'cypher',
    isOverride: false
  };
}

export type LexiconFilter = {
  search?: string;
  pos?: string;
  status?: 'all' | 'manual' | 'backfilled';
  sortBy?: 'gloss' | 'phonemic' | 'pos' | 'source' | 'notes' | 'id';
  sortDir?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
};

function matchesLexiconFilter(
  entry: StoredLexiconEntry,
  filter: Pick<LexiconFilter, 'search' | 'pos' | 'status'>
): boolean {
  if (filter.search) {
    const q = filter.search.toLowerCase();
    const inGloss = entry.gloss.toLowerCase().includes(q);
    const inPhon = entry.phonemic.toLowerCase().includes(q);
    const inNotes = (entry.notes ?? '').toLowerCase().includes(q);
    if (!inGloss && !inPhon && !inNotes) return false;
  }
  if (filter.pos && entry.pos !== filter.pos) {
    return false;
  }
  if (filter.status === 'manual' && !entry.isOverride) {
    return false;
  }
  if (filter.status === 'backfilled' && !(!entry.isOverride || entry.notes === 'backfilled')) {
    return false;
  }
  return true;
}

export function listLexiconEntries(filter: LexiconFilter = {}, store: ConlangStore): StoredLexiconEntry[] {
  const filtered = store.lexicon.filter(entry => matchesLexiconFilter(entry, filter));
  const dir = filter.sortDir === 'desc' ? -1 : 1;
  const sortBy = filter.sortBy ?? 'gloss';

  const sorted = [...filtered].sort((a, b) => {
    let cmp = 0;
    switch (sortBy) {
      case 'id':
        cmp = a.id - b.id;
        break;
      case 'phonemic':
        cmp = compareCodepoint(a.phonemic.toLowerCase(), b.phonemic.toLowerCase());
        break;
      case 'pos':
        cmp = compareCodepoint(a.pos.toLowerCase(), b.pos.toLowerCase());
        break;
      case 'source':
        cmp = compareCodepoint(a.source.toLowerCase(), b.source.toLowerCase());
        break;
      case 'notes':
        cmp = compareCodepoint((a.notes ?? '').toLowerCase(), (b.notes ?? '').toLowerCase());
        break;
      case 'gloss':
      default:
        cmp = compareCodepoint(a.gloss.toLowerCase(), b.gloss.toLowerCase());
        break;
    }
    return (cmp * dir) || (a.id - b.id);
  });

  if (filter.page !== undefined && filter.pageSize !== undefined) {
    const pageSize = Math.max(1, Math.min(500, Math.floor(filter.pageSize)));
    const page = Math.max(1, Math.floor(filter.page));
    const start = (page - 1) * pageSize;
    return sorted.slice(start, start + pageSize);
  }
  return sorted;
}

export function countLexiconEntries(
  filter: Pick<LexiconFilter, 'search' | 'pos' | 'status'> = {},
  store: ConlangStore
): number {
  let count = 0;
  for (const entry of store.lexicon) {
    if (matchesLexiconFilter(entry, filter)) count += 1;
  }
  return count;
}

export function createLexiconEntry(input: LexiconEntry, store: ConlangStore): number {
  const entry = LexiconEntrySchema.parse(input);
  const id = store.allocateId('lexicon');
  store.lexicon.push({
    id,
    gloss: entry.gloss,
    phonemic: entry.phonemic,
    scriptForm: entry.scriptForm ?? null,
    pos: entry.pos,
    isOverride: entry.isOverride ?? true,
    source: entry.source ?? 'manual',
    notes: entry.notes ?? null,
    updatedAt: new Date().toISOString()
  });
  store.bumpLexiconVersion();
  return id;
}

export function updateLexiconEntry(id: number, input: LexiconEntry, store: ConlangStore): boolean {
  const entry = LexiconEntrySchema.parse(input);
  const existing = store.lexicon.find(item => item.id === id);
  if (!existing) return false;
  existing.gloss = entry.gloss;
  existing.phonemic = entry.phonemic;
  existing.scriptForm = entry.scriptForm ?? null;
  existing.pos = entry.pos;
  existing.isOverride = entry.isOverride === undefined ? existing.isOverride : entry.isOverride;
  existing.source = entry.source ?? existing.source;
  existing.notes = entry.notes ?? null;
  existing.updatedAt = new Date().toISOString();
  store.bumpLexiconVersion();
  return true;
}

export function deleteLexiconEntry(id: number, store: ConlangStore): boolean {
  const idx = store.lexicon.findIndex(item => item.id === id);
  if (idx === -1) return false;
  store.lexicon.splice(idx, 1);
  store.bumpLexiconVersion();
  return true;
}

export function upsertManualEntry(input: LexiconEntry, store: ConlangStore): void {
  const entry = LexiconEntrySchema.parse(input);
  const existing = store.lexicon
    .filter(item => item.gloss === entry.gloss && item.pos === entry.pos && item.isOverride)
    .sort((a, b) => a.id - b.id)[0];
  if (existing) {
    existing.phonemic = entry.phonemic;
    existing.scriptForm = entry.scriptForm ?? null;
    existing.notes = entry.notes ?? null;
    existing.source = 'manual';
    existing.updatedAt = new Date().toISOString();
    store.bumpLexiconVersion();
  } else {
    const id = store.allocateId('lexicon');
    store.lexicon.push({
      id,
      gloss: entry.gloss,
      phonemic: entry.phonemic,
      scriptForm: entry.scriptForm ?? null,
      pos: entry.pos,
      isOverride: true,
      source: 'manual',
      notes: entry.notes ?? null,
      updatedAt: new Date().toISOString()
    });
    store.bumpLexiconVersion();
  }
}
