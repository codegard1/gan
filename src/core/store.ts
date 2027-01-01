import type { CypherRule, GrammarSpec, OrthoRule } from './types.js';

export type StoredLexiconEntry = {
  id: number;
  gloss: string;
  phonemic: string;
  scriptForm: string | null;
  pos: string;
  isOverride: boolean;
  source: string;
  notes: string | null;
  updatedAt: string;
};

export type StoredOrthoRule = OrthoRule & { id: number };

export type StoredCypherRule = CypherRule & { id: number };

export type StoredCorpusEntry = {
  id: number;
  english: string;
  phonemic: string | null;
  rawScript: string | null;
  interlinearGloss: string | null;
  needsReview: boolean;
  reviewReason: string | null;
  createdAt: string;
  /** When the entry was last saved. Absent until it is first edited or approved. */
  updatedAt?: string;
};

export type StoreSnapshot = {
  lexicon: StoredLexiconEntry[];
  orthoRules: StoredOrthoRule[];
  cypherRules: StoredCypherRule[];
  grammar: GrammarSpec | null;
  grammarUpdatedAt: string | null;
  corpus: StoredCorpusEntry[];
};

export type StoreDomain = 'lexicon' | 'orthoRules' | 'cypherRules' | 'corpus';

export type LexiconIndexes = {
  exactGloss: Map<string, StoredLexiconEntry[]>;
  lowerGloss: Map<string, StoredLexiconEntry[]>;
};

export class ConlangStore {
  lexicon: StoredLexiconEntry[];
  orthoRules: StoredOrthoRule[];
  cypherRules: StoredCypherRule[];
  grammar: GrammarSpec | null;
  grammarUpdatedAt: string | null;
  corpus: StoredCorpusEntry[];

  private counters: Record<StoreDomain, number>;
  private lexiconVersion = 0;
  private cachedLexiconVersion = -1;
  private cachedIndexes: LexiconIndexes | null = null;

  constructor(initial: Partial<StoreSnapshot> = {}) {
    this.lexicon = initial.lexicon ? initial.lexicon.map(e => ({ ...e })) : [];
    this.orthoRules = initial.orthoRules ? initial.orthoRules.map(r => ({ ...r })) : [];
    this.cypherRules = initial.cypherRules ? initial.cypherRules.map(r => ({ ...r })) : [];
    this.grammar = initial.grammar ?? null;
    this.grammarUpdatedAt = initial.grammarUpdatedAt ?? null;
    this.corpus = initial.corpus ? initial.corpus.map(c => ({ ...c })) : [];

    this.counters = {
      lexicon: nextIdFrom(this.lexicon),
      orthoRules: nextIdFrom(this.orthoRules),
      cypherRules: nextIdFrom(this.cypherRules),
      corpus: nextIdFrom(this.corpus)
    };
  }

  allocateId(domain: StoreDomain): number {
    const id = this.counters[domain];
    this.counters[domain] = id + 1;
    return id;
  }

  ensureCounterAbove(domain: StoreDomain, id: number): void {
    if (id >= this.counters[domain]) {
      this.counters[domain] = id + 1;
    }
  }

  bumpLexiconVersion(): void {
    this.lexiconVersion += 1;
  }

  getLexiconIndexes(): LexiconIndexes {
    if (this.cachedIndexes && this.cachedLexiconVersion === this.lexiconVersion) {
      return this.cachedIndexes;
    }
    const exactGloss = new Map<string, StoredLexiconEntry[]>();
    const lowerGloss = new Map<string, StoredLexiconEntry[]>();

    for (const entry of this.lexicon) {
      let exactBucket = exactGloss.get(entry.gloss);
      if (!exactBucket) {
        exactBucket = [];
        exactGloss.set(entry.gloss, exactBucket);
      }
      exactBucket.push(entry);

      const lower = entry.gloss.toLowerCase();
      let lowerBucket = lowerGloss.get(lower);
      if (!lowerBucket) {
        lowerBucket = [];
        lowerGloss.set(lower, lowerBucket);
      }
      lowerBucket.push(entry);
    }

    const byPrecedence = (a: StoredLexiconEntry, b: StoredLexiconEntry) =>
      (Number(b.isOverride) - Number(a.isOverride)) || (a.id - b.id);

    for (const bucket of exactGloss.values()) bucket.sort(byPrecedence);
    for (const bucket of lowerGloss.values()) bucket.sort(byPrecedence);

    this.cachedIndexes = { exactGloss, lowerGloss };
    this.cachedLexiconVersion = this.lexiconVersion;
    return this.cachedIndexes;
  }
}

function nextIdFrom(items: { id: number }[]): number {
  let max = 0;
  for (const item of items) {
    if (item.id > max) max = item.id;
  }
  return max + 1;
}

export function createStore(initial?: Partial<StoreSnapshot>): ConlangStore {
  return new ConlangStore(initial);
}
