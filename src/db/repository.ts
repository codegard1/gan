import { addCorpusEntry, deleteCorpusEntry, evaluateCorpusEntry, updateCorpusEntry } from '../core/corpus.js';
import { createCypherRule, deleteCypherRule, updateCypherRule } from '../core/cypher.js';
import { defaultGrammarSpec, saveGrammarSpec } from '../core/grammar.js';
import { createLexiconEntry, deleteLexiconEntry, updateLexiconEntry } from '../core/lexicon.js';
import { createOrthoRule, deleteOrthoRule, updateOrthoRule, type OrthoRuleInput } from '../core/orthography.js';
import { defaultSeedDir, seedStore } from '../core/seeds.js';
import { createStore, type ConlangStore } from '../core/store.js';
import {
  CorpusEntrySchema,
  CypherRuleSchema,
  GrammarSpecSchema,
  LexiconEntrySchema,
  OrthoRuleSchema,
  type CorpusEntry,
  type CypherRuleInput,
  type GrammarSpec,
  type LexiconEntry
} from '../core/types.js';
import type { JsonValidationDomain } from '../core/validation.js';
import {
  createMongoDriver,
  resolveMongoConfig,
  type MongoCorpusDoc,
  type MongoCypherRuleDoc,
  type MongoGrammarDoc,
  type MongoLexiconDoc,
  type MongoOrthoRuleDoc,
  type MongoSnapshot,
  type MongoStoreDriver,
  type MongoSyncMetaDoc
} from './mongo.js';

export type BackendKind = 'mongodb' | 'seed';

export function detectBackendKind(): BackendKind {
  const explicit = (process.env.DATA_BACKEND ?? '').trim().toLowerCase();
  if (explicit === 'mongodb') return 'mongodb';
  if (explicit === 'seed') return 'seed';
  if ((process.env.MONGODB_URI ?? '').trim().length > 0) {
    return 'mongodb';
  }
  return 'seed';
}

const DEFAULT_CACHE_TTL_MS = 15_000;

export function hydrateStoreFromMongo(snapshot: MongoSnapshot): ConlangStore {
  return createStore({
    lexicon: snapshot.lexicon.map(row => ({
      id: row._id,
      gloss: row.gloss,
      phonemic: row.phonemic,
      scriptForm: row.scriptForm ?? null,
      pos: row.pos,
      isOverride: Boolean(row.isOverride),
      source: row.source,
      notes: row.notes ?? null,
      updatedAt: row.updatedAt
    })),
    orthoRules: snapshot.orthoRules.map(row => ({
      id: row._id,
      phonemicSeq: row.phonemicSeq,
      scriptSeq: row.scriptSeq,
      contextLeft: row.contextLeft ?? null,
      contextRight: row.contextRight ?? null,
      priority: row.priority,
      direction: row.direction,
      glyphUrl: row.glyphUrl ?? null
    })),
    cypherRules: snapshot.cypherRules.map(row => ({
      id: row._id,
      ruleType: row.ruleType,
      pattern: row.pattern,
      replacement: row.replacement,
      priority: row.priority,
      enabled: Boolean(row.enabled),
      notes: row.notes ?? null
    })),
    grammar: snapshot.grammar ? GrammarSpecSchema.parse(snapshot.grammar.spec) : null,
    grammarUpdatedAt: snapshot.grammar?.updatedAt ?? null,
    corpus: snapshot.corpus.map(row => ({
      id: row._id,
      english: row.english,
      phonemic: row.phonemic ?? null,
      rawScript: row.rawScript ?? null,
      interlinearGloss: row.interlinearGloss ?? null,
      needsReview: Boolean(row.needsReview),
      reviewReason: row.reviewReason ?? null,
      createdAt: row.createdAt,
      ...(row.updatedAt ? { updatedAt: row.updatedAt } : {})
    }))
  });
}

export interface Repository {
  readonly backend: BackendKind;
  getState(): Promise<{ store: ConlangStore; syncedAt: string | null }>;
  createLexicon(input: LexiconEntry): Promise<number>;
  updateLexicon(id: number, input: LexiconEntry): Promise<boolean>;
  deleteLexicon(id: number): Promise<boolean>;
  createOrthoRule(input: OrthoRuleInput): Promise<number>;
  updateOrthoRule(id: number, input: OrthoRuleInput): Promise<boolean>;
  deleteOrthoRule(id: number): Promise<boolean>;
  createCypherRule(input: CypherRuleInput): Promise<number>;
  updateCypherRule(id: number, input: CypherRuleInput): Promise<boolean>;
  deleteCypherRule(id: number): Promise<boolean>;
  saveGrammar(input: GrammarSpec): Promise<GrammarSpec>;
  addCorpus(input: CorpusEntry): Promise<number>;
  updateCorpus(id: number, input: CorpusEntry): Promise<boolean>;
  deleteCorpus(id: number): Promise<boolean>;
  replaceDomain(domain: JsonValidationDomain, parsed: unknown): Promise<number>;
}

function storeCounts(store: ConlangStore): MongoSyncMetaDoc['counts'] {
  return {
    lexicon: store.lexicon.length,
    orthoRules: store.orthoRules.length,
    cypherRules: store.cypherRules.length,
    grammar: 1,
    corpus: store.corpus.length
  };
}

export class MongoStoreCache {
  private cachedStore: ConlangStore | null = null;
  private cachedSyncedAt: string | null = null;
  private checkedAt = 0;

  constructor(
    readonly driver: MongoStoreDriver,
    private readonly ttlMs = DEFAULT_CACHE_TTL_MS
  ) {}

  async getStore(): Promise<{ store: ConlangStore; syncedAt: string | null }> {
    const now = Date.now();
    if (this.cachedStore && now - this.checkedAt < this.ttlMs) {
      return { store: this.cachedStore, syncedAt: this.cachedSyncedAt };
    }

    const remoteSyncedAt = await this.driver.readSyncTimestamp();
    this.checkedAt = now;
    if (this.cachedStore && remoteSyncedAt && remoteSyncedAt === this.cachedSyncedAt) {
      return { store: this.cachedStore, syncedAt: this.cachedSyncedAt };
    }

    const snapshot = await this.driver.readSnapshot();
    const nextStore = hydrateStoreFromMongo(snapshot);
    this.cachedStore = nextStore;
    this.cachedSyncedAt = snapshot.meta?.syncedAt ?? remoteSyncedAt ?? null;
    return { store: nextStore, syncedAt: this.cachedSyncedAt };
  }

  setSyncedAt(syncedAt: string): void {
    this.cachedSyncedAt = syncedAt;
    this.checkedAt = Date.now();
  }

  invalidate(): void {
    this.checkedAt = 0;
  }

  async close(): Promise<void> {
    this.cachedStore = null;
    await this.driver.close();
  }
}

export class MongoRepository implements Repository {
  readonly backend: BackendKind = 'mongodb';
  private readonly cache: MongoStoreCache;

  constructor(driver: MongoStoreDriver, ttlMs = DEFAULT_CACHE_TTL_MS) {
    this.cache = new MongoStoreCache(driver, ttlMs);
  }

  async getState(): Promise<{ store: ConlangStore; syncedAt: string | null }> {
    return this.cache.getStore();
  }

  private async touch(store: ConlangStore): Promise<void> {
    const syncedAt = await this.cache.driver.touchSyncMeta(storeCounts(store));
    this.cache.setSyncedAt(syncedAt);
  }

  async createLexicon(input: LexiconEntry): Promise<number> {
    const entry = LexiconEntrySchema.parse(input);
    const { store } = await this.getState();
    const id = await this.cache.driver.allocateId('lexicon');
    const now = new Date().toISOString();
    const doc: MongoLexiconDoc = {
      _id: id,
      gloss: entry.gloss,
      phonemic: entry.phonemic,
      scriptForm: entry.scriptForm ?? null,
      pos: entry.pos,
      isOverride: entry.isOverride ?? true,
      source: entry.source ?? 'manual',
      notes: entry.notes ?? null,
      updatedAt: now
    };
    await this.cache.driver.upsertDoc('lexicon', doc);
    store.lexicon.push({
      id: doc._id,
      gloss: doc.gloss,
      phonemic: doc.phonemic,
      scriptForm: doc.scriptForm,
      pos: doc.pos,
      isOverride: doc.isOverride,
      source: doc.source,
      notes: doc.notes,
      updatedAt: doc.updatedAt
    });
    store.ensureCounterAbove('lexicon', id);
    store.bumpLexiconVersion();
    await this.touch(store);
    return id;
  }

  async updateLexicon(id: number, input: LexiconEntry): Promise<boolean> {
    const entry = LexiconEntrySchema.parse(input);
    const { store } = await this.getState();
    const existing = store.lexicon.find(item => item.id === id);
    if (!existing) return false;
    const now = new Date().toISOString();
    const doc: MongoLexiconDoc = {
      _id: id,
      gloss: entry.gloss,
      phonemic: entry.phonemic,
      scriptForm: entry.scriptForm ?? null,
      pos: entry.pos,
      isOverride: entry.isOverride === undefined ? existing.isOverride : entry.isOverride,
      source: entry.source ?? existing.source,
      notes: entry.notes ?? null,
      updatedAt: now
    };
    const updated = await this.cache.driver.updateDoc('lexicon', id, doc);
    if (!updated) return false;
    existing.gloss = doc.gloss;
    existing.phonemic = doc.phonemic;
    existing.scriptForm = doc.scriptForm;
    existing.pos = doc.pos;
    existing.isOverride = doc.isOverride;
    existing.source = doc.source;
    existing.notes = doc.notes;
    existing.updatedAt = doc.updatedAt;
    store.bumpLexiconVersion();
    await this.touch(store);
    return true;
  }

  async deleteLexicon(id: number): Promise<boolean> {
    const { store } = await this.getState();
    const deleted = await this.cache.driver.deleteDoc('lexicon', id);
    if (!deleted) return false;
    const idx = store.lexicon.findIndex(item => item.id === id);
    if (idx !== -1) {
      store.lexicon.splice(idx, 1);
      store.bumpLexiconVersion();
    }
    await this.touch(store);
    return true;
  }

  async createOrthoRule(input: OrthoRuleInput): Promise<number> {
    const rule = OrthoRuleSchema.parse(input);
    const { store } = await this.getState();
    const id = await this.cache.driver.allocateId('ortho_rules');
    const doc: MongoOrthoRuleDoc = {
      _id: id,
      phonemicSeq: rule.phonemicSeq,
      scriptSeq: rule.scriptSeq,
      contextLeft: rule.contextLeft ?? null,
      contextRight: rule.contextRight ?? null,
      priority: rule.priority,
      direction: rule.direction,
      glyphUrl: rule.glyphUrl ?? null
    };
    await this.cache.driver.upsertDoc('ortho_rules', doc);
    store.orthoRules.push({
      id: doc._id,
      phonemicSeq: doc.phonemicSeq,
      scriptSeq: doc.scriptSeq,
      contextLeft: doc.contextLeft,
      contextRight: doc.contextRight,
      priority: doc.priority,
      direction: doc.direction,
      glyphUrl: doc.glyphUrl
    });
    store.ensureCounterAbove('orthoRules', id);
    await this.touch(store);
    return id;
  }

  async updateOrthoRule(id: number, input: OrthoRuleInput): Promise<boolean> {
    const rule = OrthoRuleSchema.parse(input);
    const { store } = await this.getState();
    const existing = store.orthoRules.find(item => item.id === id);
    if (!existing) return false;
    const doc: MongoOrthoRuleDoc = {
      _id: id,
      phonemicSeq: rule.phonemicSeq,
      scriptSeq: rule.scriptSeq,
      contextLeft: rule.contextLeft ?? null,
      contextRight: rule.contextRight ?? null,
      priority: rule.priority,
      direction: rule.direction,
      glyphUrl: rule.glyphUrl ?? null
    };
    const updated = await this.cache.driver.updateDoc('ortho_rules', id, doc);
    if (!updated) return false;
    existing.phonemicSeq = doc.phonemicSeq;
    existing.scriptSeq = doc.scriptSeq;
    existing.contextLeft = doc.contextLeft;
    existing.contextRight = doc.contextRight;
    existing.priority = doc.priority;
    existing.direction = doc.direction;
    existing.glyphUrl = doc.glyphUrl;
    await this.touch(store);
    return true;
  }

  async deleteOrthoRule(id: number): Promise<boolean> {
    const { store } = await this.getState();
    const deleted = await this.cache.driver.deleteDoc('ortho_rules', id);
    if (!deleted) return false;
    const idx = store.orthoRules.findIndex(item => item.id === id);
    if (idx !== -1) store.orthoRules.splice(idx, 1);
    await this.touch(store);
    return true;
  }

  async createCypherRule(input: CypherRuleInput): Promise<number> {
    const rule = CypherRuleSchema.parse(input);
    const { store } = await this.getState();
    const id = await this.cache.driver.allocateId('cypher_rules');
    const doc: MongoCypherRuleDoc = {
      _id: id,
      ruleType: rule.ruleType,
      pattern: rule.pattern,
      replacement: rule.replacement,
      priority: rule.priority,
      enabled: rule.enabled,
      notes: rule.notes ?? null
    };
    await this.cache.driver.upsertDoc('cypher_rules', doc);
    store.cypherRules.push({
      id: doc._id,
      ruleType: doc.ruleType,
      pattern: doc.pattern,
      replacement: doc.replacement,
      priority: doc.priority,
      enabled: doc.enabled,
      notes: doc.notes
    });
    store.ensureCounterAbove('cypherRules', id);
    await this.touch(store);
    return id;
  }

  async updateCypherRule(id: number, input: CypherRuleInput): Promise<boolean> {
    const rule = CypherRuleSchema.parse(input);
    const { store } = await this.getState();
    const existing = store.cypherRules.find(item => item.id === id);
    if (!existing) return false;
    const doc: MongoCypherRuleDoc = {
      _id: id,
      ruleType: rule.ruleType,
      pattern: rule.pattern,
      replacement: rule.replacement,
      priority: rule.priority,
      enabled: rule.enabled,
      notes: rule.notes ?? null
    };
    const updated = await this.cache.driver.updateDoc('cypher_rules', id, doc);
    if (!updated) return false;
    existing.ruleType = doc.ruleType;
    existing.pattern = doc.pattern;
    existing.replacement = doc.replacement;
    existing.priority = doc.priority;
    existing.enabled = doc.enabled;
    existing.notes = doc.notes;
    await this.touch(store);
    return true;
  }

  async deleteCypherRule(id: number): Promise<boolean> {
    const { store } = await this.getState();
    const deleted = await this.cache.driver.deleteDoc('cypher_rules', id);
    if (!deleted) return false;
    const idx = store.cypherRules.findIndex(item => item.id === id);
    if (idx !== -1) store.cypherRules.splice(idx, 1);
    await this.touch(store);
    return true;
  }

  async saveGrammar(input: GrammarSpec): Promise<GrammarSpec> {
    const spec = GrammarSpecSchema.parse(input);
    const { store } = await this.getState();
    const updatedAt = new Date().toISOString();
    const doc: MongoGrammarDoc = { _id: 1, spec, updatedAt };
    await this.cache.driver.upsertDoc('grammar_spec', doc);
    store.grammar = spec;
    store.grammarUpdatedAt = updatedAt;
    await this.touch(store);
    return spec;
  }

  async addCorpus(input: CorpusEntry): Promise<number> {
    const { store } = await this.getState();
    const evaluated = evaluateCorpusEntry(input, store);
    const id = await this.cache.driver.allocateId('corpus');
    const createdAt = new Date().toISOString();
    const doc: MongoCorpusDoc = {
      _id: id,
      english: evaluated.english,
      phonemic: evaluated.phonemic,
      rawScript: evaluated.rawScript,
      interlinearGloss: evaluated.interlinearGloss,
      needsReview: evaluated.needsReview,
      reviewReason: evaluated.reviewReason,
      createdAt
    };
    await this.cache.driver.upsertDoc('corpus', doc);
    store.corpus.push({
      id: doc._id,
      english: doc.english,
      phonemic: doc.phonemic,
      rawScript: doc.rawScript,
      interlinearGloss: doc.interlinearGloss,
      needsReview: doc.needsReview,
      reviewReason: doc.reviewReason,
      createdAt: doc.createdAt
    });
    store.ensureCounterAbove('corpus', id);
    await this.touch(store);
    return id;
  }

  async updateCorpus(id: number, input: CorpusEntry): Promise<boolean> {
    const { store } = await this.getState();
    const existing = store.corpus.find(item => item.id === id);
    if (!existing) return false;
    const evaluated = evaluateCorpusEntry(input, store);
    const doc: MongoCorpusDoc = {
      _id: id,
      english: evaluated.english,
      phonemic: evaluated.phonemic,
      rawScript: evaluated.rawScript,
      interlinearGloss: evaluated.interlinearGloss,
      needsReview: evaluated.needsReview,
      reviewReason: evaluated.reviewReason,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString()
    };
    const updated = await this.cache.driver.updateDoc('corpus', id, doc);
    if (!updated) return false;
    existing.english = doc.english;
    existing.phonemic = doc.phonemic;
    existing.rawScript = doc.rawScript;
    existing.interlinearGloss = doc.interlinearGloss;
    existing.needsReview = doc.needsReview;
    existing.reviewReason = doc.reviewReason;
    existing.updatedAt = doc.updatedAt;
    await this.touch(store);
    return true;
  }

  async deleteCorpus(id: number): Promise<boolean> {
    const { store } = await this.getState();
    const deleted = await this.cache.driver.deleteDoc('corpus', id);
    if (!deleted) return false;
    const idx = store.corpus.findIndex(item => item.id === id);
    if (idx !== -1) store.corpus.splice(idx, 1);
    await this.touch(store);
    return true;
  }

  async replaceDomain(domain: JsonValidationDomain, parsed: unknown): Promise<number> {
    const { store } = await this.getState();
    const now = new Date().toISOString();
    let count = 0;

    if (domain === 'grammar') {
      const spec = GrammarSpecSchema.parse(parsed);
      const doc: MongoGrammarDoc = { _id: 1, spec, updatedAt: now };
      await this.cache.driver.replaceCollection('grammar_spec', [doc]);
      store.grammar = spec;
      store.grammarUpdatedAt = now;
      count = 1;
    } else if (domain === 'lexicon') {
      const items = (parsed as LexiconEntry[]).map((item, idx) => {
        const e = LexiconEntrySchema.parse(item);
        return {
          _id: idx + 1,
          gloss: e.gloss,
          phonemic: e.phonemic,
          scriptForm: e.scriptForm ?? null,
          pos: e.pos,
          isOverride: e.isOverride ?? true,
          source: e.source ?? 'manual',
          notes: e.notes ?? null,
          updatedAt: now
        } satisfies MongoLexiconDoc;
      });
      await this.cache.driver.replaceCollection('lexicon', items);
      store.lexicon = items.map(d => ({
        id: d._id,
        gloss: d.gloss,
        phonemic: d.phonemic,
        scriptForm: d.scriptForm,
        pos: d.pos,
        isOverride: d.isOverride,
        source: d.source,
        notes: d.notes,
        updatedAt: d.updatedAt
      }));
      store.ensureCounterAbove('lexicon', items.length);
      store.bumpLexiconVersion();
      count = items.length;
    } else if (domain === 'orthoRules') {
      const items = (parsed as OrthoRuleInput[]).map((item, idx) => {
        const r = OrthoRuleSchema.parse(item);
        return {
          _id: idx + 1,
          phonemicSeq: r.phonemicSeq,
          scriptSeq: r.scriptSeq,
          contextLeft: r.contextLeft ?? null,
          contextRight: r.contextRight ?? null,
          priority: r.priority,
          direction: r.direction,
          glyphUrl: r.glyphUrl ?? null
        } satisfies MongoOrthoRuleDoc;
      });
      await this.cache.driver.replaceCollection('ortho_rules', items);
      store.orthoRules = items.map(d => ({
        id: d._id,
        phonemicSeq: d.phonemicSeq,
        scriptSeq: d.scriptSeq,
        contextLeft: d.contextLeft,
        contextRight: d.contextRight,
        priority: d.priority,
        direction: d.direction,
        glyphUrl: d.glyphUrl
      }));
      store.ensureCounterAbove('orthoRules', items.length);
      count = items.length;
    } else if (domain === 'cypherRules') {
      const items = (parsed as CypherRuleInput[]).map((item, idx) => {
        const r = CypherRuleSchema.parse(item);
        return {
          _id: idx + 1,
          ruleType: r.ruleType,
          pattern: r.pattern,
          replacement: r.replacement,
          priority: r.priority,
          enabled: r.enabled,
          notes: r.notes ?? null
        } satisfies MongoCypherRuleDoc;
      });
      await this.cache.driver.replaceCollection('cypher_rules', items);
      store.cypherRules = items.map(d => ({
        id: d._id,
        ruleType: d.ruleType,
        pattern: d.pattern,
        replacement: d.replacement,
        priority: d.priority,
        enabled: d.enabled,
        notes: d.notes
      }));
      store.ensureCounterAbove('cypherRules', items.length);
      count = items.length;
    } else if (domain === 'corpus') {
      const items = (parsed as CorpusEntry[]).map((item, idx) => {
        const evaluated = evaluateCorpusEntry(item, store);
        return {
          _id: idx + 1,
          english: evaluated.english,
          phonemic: evaluated.phonemic,
          rawScript: evaluated.rawScript,
          interlinearGloss: evaluated.interlinearGloss,
          needsReview: evaluated.needsReview,
          reviewReason: evaluated.reviewReason,
          createdAt: now
        } satisfies MongoCorpusDoc;
      });
      await this.cache.driver.replaceCollection('corpus', items);
      store.corpus = items.map(d => ({
        id: d._id,
        english: d.english,
        phonemic: d.phonemic,
        rawScript: d.rawScript,
        interlinearGloss: d.interlinearGloss,
        needsReview: d.needsReview,
        reviewReason: d.reviewReason,
        createdAt: d.createdAt
      }));
      store.ensureCounterAbove('corpus', items.length);
      count = items.length;
    }

    await this.touch(store);
    return count;
  }
}

export class SeedMemoryRepository implements Repository {
  readonly backend: BackendKind = 'seed';
  private store: ConlangStore | null;
  private readonly seedDir: string;

  constructor(options: { store?: ConlangStore; seedDir?: string } = {}) {
    this.store = options.store ?? null;
    this.seedDir = options.seedDir ?? defaultSeedDir;
  }

  private ensureStore(): ConlangStore {
    if (!this.store) {
      const s = createStore();
      seedStore({ store: s, seedDir: this.seedDir, reset: true });
      if (!s.grammar) {
        s.grammar = defaultGrammarSpec;
      }
      this.store = s;
    }
    return this.store;
  }

  async getState(): Promise<{ store: ConlangStore; syncedAt: string | null }> {
    return { store: this.ensureStore(), syncedAt: null };
  }

  async createLexicon(input: LexiconEntry): Promise<number> {
    return createLexiconEntry(input, this.ensureStore());
  }

  async updateLexicon(id: number, input: LexiconEntry): Promise<boolean> {
    return updateLexiconEntry(id, input, this.ensureStore());
  }

  async deleteLexicon(id: number): Promise<boolean> {
    return deleteLexiconEntry(id, this.ensureStore());
  }

  async createOrthoRule(input: OrthoRuleInput): Promise<number> {
    return createOrthoRule(input, this.ensureStore());
  }

  async updateOrthoRule(id: number, input: OrthoRuleInput): Promise<boolean> {
    return updateOrthoRule(id, input, this.ensureStore());
  }

  async deleteOrthoRule(id: number): Promise<boolean> {
    return deleteOrthoRule(id, this.ensureStore());
  }

  async createCypherRule(input: CypherRuleInput): Promise<number> {
    return createCypherRule(input, this.ensureStore());
  }

  async updateCypherRule(id: number, input: CypherRuleInput): Promise<boolean> {
    return updateCypherRule(id, input, this.ensureStore());
  }

  async deleteCypherRule(id: number): Promise<boolean> {
    return deleteCypherRule(id, this.ensureStore());
  }

  async saveGrammar(input: GrammarSpec): Promise<GrammarSpec> {
    return saveGrammarSpec(input, this.ensureStore());
  }

  async addCorpus(input: CorpusEntry): Promise<number> {
    return addCorpusEntry(input, this.ensureStore());
  }

  async updateCorpus(id: number, input: CorpusEntry): Promise<boolean> {
    return updateCorpusEntry(id, input, this.ensureStore());
  }

  async deleteCorpus(id: number): Promise<boolean> {
    return deleteCorpusEntry(id, this.ensureStore());
  }

  async replaceDomain(domain: JsonValidationDomain, parsed: unknown): Promise<number> {
    const store = this.ensureStore();
    if (domain === 'grammar') {
      saveGrammarSpec(parsed as GrammarSpec, store);
      return 1;
    }
    if (domain === 'lexicon') {
      const items = parsed as LexiconEntry[];
      store.lexicon = [];
      store.bumpLexiconVersion();
      for (const item of items) createLexiconEntry(item, store);
      return items.length;
    }
    if (domain === 'orthoRules') {
      const items = parsed as OrthoRuleInput[];
      store.orthoRules = [];
      for (const item of items) createOrthoRule(item, store);
      return items.length;
    }
    if (domain === 'cypherRules') {
      const items = parsed as CypherRuleInput[];
      store.cypherRules = [];
      for (const item of items) createCypherRule(item, store);
      return items.length;
    }
    if (domain === 'corpus') {
      const items = parsed as CorpusEntry[];
      store.corpus = [];
      for (const item of items) addCorpusEntry(item, store);
      return items.length;
    }
    return 0;
  }
}

let globalMongoRepository: MongoRepository | null = null;
let globalSeedRepository: SeedMemoryRepository | null = null;

function getGlobalMongoRepository(): MongoRepository {
  if (!globalMongoRepository) {
    const { uri, dbName } = resolveMongoConfig();
    const driver = createMongoDriver(uri, dbName);
    globalMongoRepository = new MongoRepository(driver);
  }
  return globalMongoRepository;
}

function getGlobalSeedRepository(seedDir: string): SeedMemoryRepository {
  if (!globalSeedRepository) {
    globalSeedRepository = new SeedMemoryRepository({ seedDir });
  }
  return globalSeedRepository;
}

export function getRepository(options: {
  repository?: Repository;
  backend?: BackendKind;
  store?: ConlangStore;
  mongoDriver?: MongoStoreDriver;
  seedDir?: string;
} = {}): Repository {
  if (options.repository) return options.repository;
  const backend = options.backend ?? (options.mongoDriver ? 'mongodb' : options.store ? 'seed' : detectBackendKind());
  if (backend === 'mongodb') {
    if (options.mongoDriver) {
      return new MongoRepository(options.mongoDriver);
    }
    return getGlobalMongoRepository();
  }
  if (options.store || options.seedDir) {
    return new SeedMemoryRepository({ store: options.store, seedDir: options.seedDir });
  }
  return getGlobalSeedRepository(options.seedDir ?? defaultSeedDir);
}
