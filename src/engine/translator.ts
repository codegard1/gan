import type { DatabaseSync } from 'node:sqlite';
import nlp from 'compromise';
import { getDatabase } from '../db/client.js';
import { traceCypherForm, type CypherTrace } from '../core/cypher.js';
import { getGrammarSpec, resolveGrammarConfig, validateSentence, type ResolvedGrammarConfig } from '../core/grammar.js';
import { findEntry, resolveWord } from '../core/lexicon.js';
import { encode, traceEncode, type OrthoEncodeSpan } from '../core/orthography.js';
import type { ResolvedToken } from '../core/types.js';

export type SentenceMood = 'declarative' | 'interrogative' | 'subjunctive';
export type MoodOption = 'auto' | SentenceMood;
export type TokenRole =
  | 'verb'
  | 'adverb'
  | 'pronoun'
  | 'noun'
  | 'adjective'
  | 'article'
  | 'preposition'
  | 'conjunction'
  | 'auxiliary'
  | 'degree'
  | 'copula'
  | 'other';

export type ParsedToken = {
  id: string;
  raw: string;
  normalized: string;
  lookupGloss: string;
  lemma?: string;
  pos: TokenRole;
  lexiconHit: boolean;
  lexiconIsOverride: boolean;
  lexiconNotes: string | null;
  lexiconPos: string | null;
  degree?: 'comparative' | 'superlative';
  degreePrefix?: string;
  degreeSourceText?: string;
  affixSuffix?: string;
  definiteness?: 'definite' | 'indefinite';
  slot?: string;
  ruleNote?: string;
  fromClause?: number;
};

export type MorphEvent = {
  rule: string;
  description: string;
  tokenIds: string[];
  before: string;
  after: string;
};

export type Layer4Token = {
  tokenId: string;
  gloss: string;
  displayGloss: string;
  role: TokenRole;
  slot: string;
  source: 'grammar' | 'manual' | 'pattern' | 'cypher';
  isBackfilled: boolean;
  degreePrefix: string | null;
  affixSuffix: string | null;
  baseInput: string;
  basePhonemic: string;
  phonemic: string;
  scriptFormOverride: string | null;
  cypherTrace: CypherTrace | null;
};

export type Layer5Token = {
  tokenId: string;
  role: TokenRole;
  slot: string;
  phonemic: string;
  script: string;
  scriptFormOverride: string | null;
  warnings: string[];
  spans: OrthoEncodeSpan[];
};

export type TranslationMetrics = {
  totalUnits: number;
  manualUnits: number;
  grammarUnits: number;
  patternUnits: number;
  cypherUnits: number;
  backfilledWords: number;
  oovWords: number;
  manualPct: number;
  grammarPct: number;
  patternPct: number;
  cypherPct: number;
  nonCypherPct: number;
};

export type LiveTranslationResult = {
  input: string;
  punctuation: string;
  mood: SentenceMood;
  moodReason: string;
  grammar: ResolvedGrammarConfig;
  surface: string;
  phonemic: string;
  script: string;
  interlinearGloss: string;
  orthoWarnings: string[];
  metrics: TranslationMetrics;
  layer1: {
    tokens: ParsedToken[];
    mood: SentenceMood;
    moodReason: string;
    punctuation: string;
  };
  layer2: {
    events: MorphEvent[];
    tokens: ParsedToken[];
  };
  layer3: {
    activeRules: string[];
    tokens: ParsedToken[];
  };
  layer4: {
    tokens: Layer4Token[];
  };
  layer5: {
    tokens: Layer5Token[];
    spans: OrthoEncodeSpan[];
    warnings: string[];
  };
};

export function translateGlossesToConlang(glosses: string[], db: DatabaseSync = getDatabase()): {
  phonemic: string; script: string; tokens: ResolvedToken[]; grammarIssues: string[]; orthoWarnings: string[];
} {
  const phrase = glosses.length > 1 ? findEntry(glosses.join(' '), undefined, db) : undefined;
  const tokens = phrase?.isOverride ? [phrase] : glosses.map(gloss => resolveWord(gloss, undefined, db));
  const { issues } = validateSentence(tokens);
  const phonemic = tokens.map(token => token.phonemic).join(' ');
  if (tokens.every(token => token.scriptForm === null)) {
    const result = encode(phonemic, db);
    return { phonemic, script: result.script, tokens, grammarIssues: issues, orthoWarnings: result.warnings };
  }
  const encoded = tokens.map(token => {
    if (token.scriptForm !== null) return { script: token.scriptForm, warnings: [] as string[] };
    return encode(token.phonemic, db);
  });
  return {
    phonemic,
    script: encoded.map(result => result.script).join(' '),
    tokens, grammarIssues: issues, orthoWarnings: encoded.flatMap(result => result.warnings)
  };
}

const PRONOUNS = new Set(['i', 'me', 'you', 'he', 'him', 'she', 'her', 'it', 'we', 'us', 'they', 'them']);
const ARTICLES_DEF = new Set(['the']);
const ARTICLES_INDEF = new Set(['a', 'an']);
const PREPOSITIONS = new Set(['with', 'for', 'to', 'from', 'in', 'on', 'at', 'by', 'of', 'under', 'over', 'near', 'without', 'about', 'into', 'through', 'between', 'before', 'after', 'around', 'against', 'during']);
const CONJUNCTIONS = new Set(['and', 'but', 'or']);
const AUXILIARIES_Q = new Set(['do', 'does', 'did']);
const AUXILIARIES_SUBJ = new Set(['may']);
const BE_FORMS = new Set(['am', 'is', 'are', 'was', 'were', 'be', 'been', 'being']);
const COMMON_VERBS = new Set([
  'want', 'see', 'help', 'love', 'like', 'hate', 'know', 'make', 'take', 'give',
  'find', 'eat', 'drink', 'run', 'walk', 'speak', 'say', 'go', 'come', 'have',
  'get', 'hear', 'read', 'write', 'buy', 'sell', 'build', 'keep', 'hold', 'need',
  'sleep', 'play', 'watch', 'live', 'work', 'learn', 'think', 'feel', 'tell', 'ask'
]);
const COMMON_ADVERBS = new Set([
  'quickly', 'slowly', 'always', 'never', 'often', 'soon', 'well', 'now', 'here',
  'there', 'quietly', 'loudly', 'very', 'really', 'still', 'only', 'not', 'also',
  'already', 'today', 'tomorrow', 'yesterday'
]);
const COMMON_ADJECTIVES = new Set([
  'red', 'blue', 'green', 'yellow', 'black', 'white', 'cold', 'hot', 'warm', 'cool',
  'big', 'small', 'tall', 'short', 'long', 'fast', 'slow', 'good', 'bad', 'old', 'new',
  'young', 'special', 'bright', 'dark', 'soft', 'hard', 'happy', 'sad', 'kind', 'strong',
  'weak', 'heavy', 'light', 'deep', 'high', 'low', 'sweet', 'loud', 'quiet', 'clear', 'great',
  'nice', 'warm', 'tiny', 'huge', 'large', 'little', 'pretty', 'ugly', 'smart', 'brave'
]);

const CONTRACTIONS: Record<string, string[]> = {
  "don't": ['do', 'not'],
  "doesn't": ['does', 'not'],
  "didn't": ['did', 'not'],
  "i'm": ['I', 'am'],
  "you're": ['you', 'are'],
  "we're": ['we', 'are'],
  "they're": ['they', 'are'],
  "he's": ['he', 'is'],
  "she's": ['she', 'is'],
  "it's": ['it', 'is'],
  "can't": ['can', 'not'],
  "cannot": ['can', 'not'],
  "won't": ['will', 'not'],
  "isn't": ['is', 'not'],
  "aren't": ['are', 'not'],
  "wasn't": ['was', 'not'],
  "weren't": ['were', 'not'],
  "haven't": ['have', 'not'],
  "hasn't": ['has', 'not'],
  "hadn't": ['had', 'not'],
  "i've": ['I', 'have'],
  "you've": ['you', 'have'],
  "we've": ['we', 'have'],
  "they've": ['they', 'have']
};

const IRREGULAR_LEMMAS: Record<string, { lemma: string; pos: TokenRole }> = {
  saw: { lemma: 'see', pos: 'verb' },
  seen: { lemma: 'see', pos: 'verb' },
  sees: { lemma: 'see', pos: 'verb' },
  wanted: { lemma: 'want', pos: 'verb' },
  wants: { lemma: 'want', pos: 'verb' },
  helped: { lemma: 'help', pos: 'verb' },
  helps: { lemma: 'help', pos: 'verb' },
  went: { lemma: 'go', pos: 'verb' },
  gone: { lemma: 'go', pos: 'verb' },
  goes: { lemma: 'go', pos: 'verb' },
  men: { lemma: 'man', pos: 'noun' },
  women: { lemma: 'woman', pos: 'noun' },
  children: { lemma: 'child', pos: 'noun' },
  people: { lemma: 'person', pos: 'noun' },
  mice: { lemma: 'mouse', pos: 'noun' },
  teeth: { lemma: 'tooth', pos: 'noun' },
  feet: { lemma: 'foot', pos: 'noun' },
  geese: { lemma: 'goose', pos: 'noun' }
};

const SYNTHETIC_DEGREE: Record<string, { degree: 'comparative' | 'superlative'; base: string }> = {
  better: { degree: 'comparative', base: 'good' },
  best: { degree: 'superlative', base: 'good' },
  worse: { degree: 'comparative', base: 'bad' },
  worst: { degree: 'superlative', base: 'bad' },
  farther: { degree: 'comparative', base: 'far' },
  farthest: { degree: 'superlative', base: 'far' },
  further: { degree: 'comparative', base: 'far' },
  furthest: { degree: 'superlative', base: 'far' },
  bigger: { degree: 'comparative', base: 'big' },
  biggest: { degree: 'superlative', base: 'big' },
  redder: { degree: 'comparative', base: 'red' },
  reddest: { degree: 'superlative', base: 'red' },
  hotter: { degree: 'comparative', base: 'hot' },
  hottest: { degree: 'superlative', base: 'hot' },
  sadder: { degree: 'comparative', base: 'sad' },
  saddest: { degree: 'superlative', base: 'sad' },
  thinner: { degree: 'comparative', base: 'thin' },
  thinnest: { degree: 'superlative', base: 'thin' },
  wetter: { degree: 'comparative', base: 'wet' },
  wettest: { degree: 'superlative', base: 'wet' },
  happier: { degree: 'comparative', base: 'happy' },
  happiest: { degree: 'superlative', base: 'happy' },
  prettier: { degree: 'comparative', base: 'pretty' },
  prettiest: { degree: 'superlative', base: 'pretty' },
  larger: { degree: 'comparative', base: 'large' },
  largest: { degree: 'superlative', base: 'large' },
  nicer: { degree: 'comparative', base: 'nice' },
  nicest: { degree: 'superlative', base: 'nice' },
  colder: { degree: 'comparative', base: 'cold' },
  coldest: { degree: 'superlative', base: 'cold' },
  warmer: { degree: 'comparative', base: 'warm' },
  warmest: { degree: 'superlative', base: 'warm' },
  cooler: { degree: 'comparative', base: 'cool' },
  coolest: { degree: 'superlative', base: 'cool' },
  older: { degree: 'comparative', base: 'old' },
  oldest: { degree: 'superlative', base: 'old' },
  newer: { degree: 'comparative', base: 'new' },
  newest: { degree: 'superlative', base: 'new' },
  faster: { degree: 'comparative', base: 'fast' },
  fastest: { degree: 'superlative', base: 'fast' },
  slower: { degree: 'comparative', base: 'slow' },
  slowest: { degree: 'superlative', base: 'slow' },
  taller: { degree: 'comparative', base: 'tall' },
  tallest: { degree: 'superlative', base: 'tall' },
  shorter: { degree: 'comparative', base: 'short' },
  shortest: { degree: 'superlative', base: 'short' },
  longer: { degree: 'comparative', base: 'long' },
  longest: { degree: 'superlative', base: 'long' },
  smaller: { degree: 'comparative', base: 'small' },
  smallest: { degree: 'superlative', base: 'small' },
  brighter: { degree: 'comparative', base: 'bright' },
  brightest: { degree: 'superlative', base: 'bright' },
  darker: { degree: 'comparative', base: 'dark' },
  darkest: { degree: 'superlative', base: 'dark' },
  stronger: { degree: 'comparative', base: 'strong' },
  strongest: { degree: 'superlative', base: 'strong' },
  weaker: { degree: 'comparative', base: 'weak' },
  weakest: { degree: 'superlative', base: 'weak' },
  younger: { degree: 'comparative', base: 'young' },
  youngest: { degree: 'superlative', base: 'young' },
  higher: { degree: 'comparative', base: 'high' },
  highest: { degree: 'superlative', base: 'high' },
  lower: { degree: 'comparative', base: 'low' },
  lowest: { degree: 'superlative', base: 'low' },
  greater: { degree: 'comparative', base: 'great' },
  greatest: { degree: 'superlative', base: 'great' },
  softer: { degree: 'comparative', base: 'soft' },
  softest: { degree: 'superlative', base: 'soft' },
  harder: { degree: 'comparative', base: 'hard' },
  hardest: { degree: 'superlative', base: 'hard' },
  sweeter: { degree: 'comparative', base: 'sweet' },
  sweetest: { degree: 'superlative', base: 'sweet' },
  louder: { degree: 'comparative', base: 'loud' },
  loudest: { degree: 'superlative', base: 'loud' },
  clearer: { degree: 'comparative', base: 'clear' },
  clearest: { degree: 'superlative', base: 'clear' },
  kinder: { degree: 'comparative', base: 'kind' },
  kindest: { degree: 'superlative', base: 'kind' }
};

type LexLookup = {
  entry: ResolvedToken & { notes: string | null };
  matchedGloss: string;
  viaLemma?: string;
};

function normalizePos(pos: string | null | undefined): TokenRole | null {
  if (!pos) return null;
  const p = pos.toLowerCase();
  if (p === 'verb' || p === 'v') return 'verb';
  if (p === 'adverb' || p === 'adv') return 'adverb';
  if (p === 'pronoun' || p === 'pron') return 'pronoun';
  if (p === 'noun' || p === 'n') return 'noun';
  if (p === 'adjective' || p === 'adj') return 'adjective';
  if (p === 'article' || p === 'art' || p === 'det' || p === 'determiner') return 'article';
  if (p === 'preposition' || p === 'prep') return 'preposition';
  if (p === 'conjunction' || p === 'conj') return 'conjunction';
  if (p === 'auxiliary' || p === 'aux') return 'auxiliary';
  return null;
}

function queryLexicon(gloss: string, db: DatabaseSync): LexLookup | null {
  const rowExact = db.prepare(`SELECT gloss, phonemic, script_form, pos, source, is_override, notes FROM lexicon
    WHERE gloss = ? ORDER BY is_override DESC, id ASC LIMIT 1`).get(gloss) as {
      gloss: string; phonemic: string; script_form: string | null; pos: string; source: string; is_override: number; notes: string | null;
    } | undefined;
  if (rowExact) {
    return {
      entry: {
        gloss: rowExact.gloss,
        phonemic: rowExact.phonemic,
        scriptForm: rowExact.script_form,
        pos: rowExact.pos,
        source: rowExact.source,
        isOverride: rowExact.is_override === 1,
        notes: rowExact.notes
      },
      matchedGloss: rowExact.gloss
    };
  }
  const lower = gloss.toLowerCase();
  const rowCI = db.prepare(`SELECT gloss, phonemic, script_form, pos, source, is_override, notes FROM lexicon
    WHERE LOWER(gloss) = ? ORDER BY is_override DESC, id ASC LIMIT 1`).get(lower) as {
      gloss: string; phonemic: string; script_form: string | null; pos: string; source: string; is_override: number; notes: string | null;
    } | undefined;
  if (rowCI) {
    return {
      entry: {
        gloss: rowCI.gloss,
        phonemic: rowCI.phonemic,
        scriptForm: rowCI.script_form,
        pos: rowCI.pos,
        source: rowCI.source,
        isOverride: rowCI.is_override === 1,
        notes: rowCI.notes
      },
      matchedGloss: rowCI.gloss
    };
  }
  return null;
}

function findLexiconWithLemma(raw: string, db: DatabaseSync): LexLookup | null {
  const lower = raw.toLowerCase();
  const direct = queryLexicon(raw, db);
  // If direct hit is an authored manual override, always return it immediately
  if (direct && direct.entry.isOverride && direct.entry.notes !== 'backfilled') {
    return direct;
  }

  // Try irregular / morphological lemmas to see if a MANUAL override exists for the base form
  const candidates: string[] = [];
  if (IRREGULAR_LEMMAS[lower]) candidates.push(IRREGULAR_LEMMAS[lower].lemma);

  // Use compromise lemmatization for nouns & verbs
  const doc = nlp(lower);
  const nounSing = doc.nouns().toSingular().text();
  if (nounSing && nounSing !== lower && /^[a-z]+$/.test(nounSing)) candidates.push(nounSing);
  const verbInf = doc.verbs().toInfinitive().text();
  if (verbInf && verbInf !== lower && /^[a-z]+$/.test(verbInf)) candidates.push(verbInf);

  // Simple rule-based fallbacks
  if (lower.length > 3 && lower.endsWith('ies')) candidates.push(`${lower.slice(0, -3)}y`);
  if (lower.length > 3 && lower.endsWith('es')) candidates.push(lower.slice(0, -2));
  if (lower.length > 2 && lower.endsWith('s') && !lower.endsWith('ss')) candidates.push(lower.slice(0, -1));
  if (lower.length > 4 && lower.endsWith('ed')) {
    candidates.push(lower.slice(0, -2));
    candidates.push(lower.slice(0, -1));
  }

  for (const cand of new Set(candidates)) {
    const hit = queryLexicon(cand, db);
    if (hit && hit.entry.isOverride && hit.entry.notes !== 'backfilled') {
      return { ...hit, viaLemma: cand };
    }
  }

  return direct;
}

function findManualVerbStem(ingWord: string, db: DatabaseSync): { lemma: string; entry: ResolvedToken } | null {
  const lower = ingWord.toLowerCase();
  if (!lower.endsWith('ing') || lower.length <= 4) return null;
  const stem = lower.slice(0, -3);
  const cands = [stem, `${stem}e`];
  if (stem.length >= 2 && stem[stem.length - 1] === stem[stem.length - 2]) {
    cands.push(stem.slice(0, -1));
  }
  for (const c of cands) {
    const hit = queryLexicon(c, db);
    if (hit && hit.entry.isOverride && hit.entry.notes !== 'backfilled' && normalizePos(hit.entry.pos) === 'verb') {
      return { lemma: c, entry: hit.entry };
    }
  }
  return null;
}

function getActiveSuffixReplacement(pattern: string, db: DatabaseSync): string | null {
  const row = db.prepare("SELECT replacement FROM cypher_rules WHERE enabled = 1 AND rule_type = 'suffix' AND pattern = ? ORDER BY priority, id LIMIT 1")
    .get(pattern) as { replacement: string } | undefined;
  return row ? row.replacement : null;
}

function guessPosHeuristic(word: string, nlpTags: Set<string>): TokenRole {
  const lower = word.toLowerCase();
  if (ARTICLES_DEF.has(lower) || ARTICLES_INDEF.has(lower)) return 'article';
  if (PRONOUNS.has(lower)) return 'pronoun';
  if (PREPOSITIONS.has(lower)) return 'preposition';
  if (CONJUNCTIONS.has(lower)) return 'conjunction';
  if (lower === 'more' || lower === 'most') return 'degree';
  if (COMMON_ADVERBS.has(lower) || (lower.length > 4 && lower.endsWith('ly'))) return 'adverb';
  if (COMMON_ADJECTIVES.has(lower)) return 'adjective';
  if (COMMON_VERBS.has(lower)) return 'verb';
  if (nlpTags.has('Pronoun')) return 'pronoun';
  if (nlpTags.has('Preposition')) return 'preposition';
  if (nlpTags.has('Conjunction')) return 'conjunction';
  if (nlpTags.has('Adverb')) return 'adverb';
  if (nlpTags.has('Adjective') || nlpTags.has('Comparative') || nlpTags.has('Superlative')) return 'adjective';
  if (nlpTags.has('Verb') || nlpTags.has('Gerund')) return 'verb';
  if (/(?:ous|ful|ive|ic|less|able|ible)$/.test(lower)) return 'adjective';
  return 'noun';
}

function splitTrailingPunctuation(input: string): { body: string; punctuation: string } {
  const trimmed = input.trim();
  const match = /^([\s\S]*?)([?!.]+)?$/.exec(trimmed);
  return {
    body: (match?.[1] ?? trimmed).trim(),
    punctuation: match?.[2] ?? ''
  };
}

function orderNp(
  tokens: ParsedToken[],
  grammar: ResolvedGrammarConfig,
  slotPrefix: string,
  activeRules: Set<string>
): ParsedToken[] {
  if (tokens.length === 0) return [];
  if (tokens.length === 1 && tokens[0].pos === 'pronoun') {
    return [{ ...tokens[0], slot: slotPrefix }];
  }

  const artTok = tokens.find(t => t.pos === 'article');
  const adjs = tokens.filter(t => t.pos === 'adjective' || t.pos === 'degree');
  const nouns = tokens.filter(t => t.pos !== 'article' && t.pos !== 'adjective' && t.pos !== 'degree');

  const outArt: ParsedToken[] = [];
  if (artTok) {
    if (ARTICLES_DEF.has(artTok.normalized) && grammar.articles.definite) {
      outArt.push({
        ...artTok,
        lookupGloss: grammar.articles.definite,
        definiteness: 'definite',
        slot: `${slotPrefix}.art`,
        ruleNote: `definite article → "${grammar.articles.definite}"`
      });
      activeRules.add(`Article "${grammar.articles.definite}" ${grammar.articles.position === 'before_noun' ? 'before' : 'after'} noun`);
    } else if (ARTICLES_INDEF.has(artTok.normalized) && grammar.articles.indefinite) {
      outArt.push({
        ...artTok,
        lookupGloss: grammar.articles.indefinite,
        definiteness: 'indefinite',
        slot: `${slotPrefix}.art`,
        ruleNote: `indefinite article → "${grammar.articles.indefinite}"`
      });
      activeRules.add(`Article "${grammar.articles.indefinite}" ${grammar.articles.position === 'before_noun' ? 'before' : 'after'} noun`);
    } else if (artTok.normalized !== 'the' && artTok.normalized !== 'a' && artTok.normalized !== 'an') {
      outArt.push({ ...artTok, slot: `${slotPrefix}.det` });
    }
  }

  const taggedNouns = nouns.map(n => ({ ...n, slot: `${slotPrefix}.noun` }));
  const taggedAdjs = adjs.map(a => ({
    ...a,
    slot: `${slotPrefix}.adj`,
    ruleNote: a.degreePrefix ? `${a.degree} "${a.degreePrefix}"` : (grammar.modifiers.adjectivePosition === 'after_noun' ? 'adj after noun' : 'adj before noun')
  }));

  if (taggedAdjs.length > 0 && taggedNouns.length > 0) {
    activeRules.add(grammar.modifiers.adjectivePosition === 'after_noun' ? 'Adjectives follow noun' : 'Adjectives precede noun');
  }

  const core = grammar.modifiers.adjectivePosition === 'after_noun'
    ? [...taggedNouns, ...taggedAdjs]
    : [...taggedAdjs, ...taggedNouns];

  return grammar.articles.position === 'before_noun'
    ? [...outArt, ...core]
    : [...core, ...outArt];
}

function readNpFrom(tokens: ParsedToken[], start: number, absorbTrailingAdj = true): { np: ParsedToken[]; next: number } {
  if (start >= tokens.length) return { np: [], next: start };
  const first = tokens[start];
  if (first.pos === 'pronoun') {
    return { np: [first], next: start + 1 };
  }
  const np: ParsedToken[] = [];
  let i = start;
  if (i < tokens.length && tokens[i].pos === 'article') {
    np.push(tokens[i++]);
  }
  while (i < tokens.length && (tokens[i].pos === 'adjective' || tokens[i].pos === 'degree')) {
    np.push(tokens[i++]);
  }
  if (i < tokens.length && tokens[i].pos === 'noun') {
    np.push(tokens[i++]);
    if (absorbTrailingAdj) {
      while (i < tokens.length && tokens[i].pos === 'adjective') {
        np.push(tokens[i++]);
      }
    }
  }
  if (np.length === 0) {
    np.push(tokens[i++]);
  }
  return { np, next: i };
}

function reorderSingleClause(
  clauseTokens: ParsedToken[],
  mood: SentenceMood,
  includeCopula: boolean,
  grammar: ResolvedGrammarConfig,
  activeRules: Set<string>,
  copulaId: string,
  isCopular = false
): ParsedToken[] {
  const makeParticle = (id: string, gloss: string, role: TokenRole, slot: string, ruleNote: string): ParsedToken => ({
    id,
    raw: gloss,
    normalized: gloss.toLowerCase(),
    lookupGloss: gloss,
    pos: role,
    lexiconHit: false,
    lexiconIsOverride: false,
    lexiconNotes: null,
    lexiconPos: role,
    slot,
    ruleNote
  });

  const verbIdx = clauseTokens.findIndex(t => t.pos === 'verb');
  if (verbIdx === -1) {
    if (isCopular && clauseTokens.length >= 2) {
      const { np: subjectRaw, next } = readNpFrom(clauseTokens, 0, false);
      const predicateRaw = clauseTokens.slice(next);
      const subjectOrdered = orderNp(subjectRaw, grammar, 'subject', activeRules);
      const predicateOrdered = predicateRaw.length > 0 && predicateRaw.every(t => t.pos === 'adjective' || t.pos === 'degree' || t.pos === 'adverb')
        ? predicateRaw.map(t => ({ ...t, slot: 'predicate' }))
        : orderNp(predicateRaw, grammar, 'predicate', activeRules);

      const copulaText = includeCopula ? grammar.moodCopulas[mood] : null;
      const copulaTag = mood === 'interrogative' ? '[INT]' : mood === 'subjunctive' ? '[SUBJ]' : '[DECL]';
      const copulaToken = copulaText
        ? makeParticle(copulaId, copulaText, 'copula', 'copula', `${mood} copula ${copulaTag} = "${copulaText}"`)
        : null;

      if (copulaToken) {
        activeRules.add(`Mood copula (${mood}): "${copulaText}"`);
      } else if (includeCopula && mood === 'declarative') {
        activeRules.add('Declarative copula omitted');
      }
      return [
        ...subjectOrdered,
        ...(copulaToken ? [copulaToken] : []),
        ...predicateOrdered
      ];
    }

    const chunks: ParsedToken[] = [];
    let i = 0;
    while (i < clauseTokens.length) {
      if (clauseTokens[i].pos === 'preposition') {
        chunks.push({ ...clauseTokens[i], slot: 'prep' });
        i += 1;
        const { np, next } = readNpFrom(clauseTokens, i);
        chunks.push(...orderNp(np, grammar, 'pp', activeRules));
        i = next;
      } else {
        const { np, next } = readNpFrom(clauseTokens, i);
        chunks.push(...orderNp(np, grammar, 'np', activeRules));
        i = next;
      }
    }
    return chunks;
  }

  const preVerb = clauseTokens.slice(0, verbIdx);
  const subjectRaw = preVerb.filter(t => t.pos !== 'adverb');
  const preAdverbs = preVerb.filter(t => t.pos === 'adverb');

  // Support serial / infinitival verb phrases (e.g. "want see" from "want to see")
  const verbTokens: ParsedToken[] = [{ ...clauseTokens[verbIdx], slot: 'verb' }];
  let afterIdx = verbIdx + 1;
  while (afterIdx < clauseTokens.length && clauseTokens[afterIdx].pos === 'verb') {
    verbTokens.push({ ...clauseTokens[afterIdx++], slot: 'verb' });
  }

  const postAdverbs: ParsedToken[] = [];
  while (afterIdx < clauseTokens.length && clauseTokens[afterIdx].pos === 'adverb') {
    postAdverbs.push(clauseTokens[afterIdx++]);
  }
  const allAdverbs = [...preAdverbs, ...postAdverbs].map(a => ({
    ...a,
    slot: 'adverb',
    ruleNote: grammar.modifiers.adverbPosition === 'after_verb' ? 'adverb follows verb' : grammar.modifiers.adverbPosition
  }));
  if (allAdverbs.length > 0) {
    activeRules.add(`Adverbs: ${grammar.modifiers.adverbPosition.replace('_', ' ')}`);
  }

  const restTokens = clauseTokens.slice(afterIdx);
  const objectRaw: ParsedToken[] = [];
  const ppChunks: { prep: ParsedToken; np: ParsedToken[] }[] = [];
  let ri = 0;
  while (ri < restTokens.length && restTokens[ri].pos !== 'preposition') {
    objectRaw.push(restTokens[ri++]);
  }
  while (ri < restTokens.length) {
    const prep = { ...restTokens[ri++], slot: 'prep' };
    const { np, next } = readNpFrom(restTokens, ri);
    ppChunks.push({ prep, np });
    ri = next;
  }

  const subjectOrdered = orderNp(subjectRaw, grammar, 'subject', activeRules);
  const objectOrdered = orderNp(objectRaw, grammar, 'object', activeRules);
  const ppOrdered = ppChunks.flatMap((chunk, idx) => [
    chunk.prep,
    ...orderNp(chunk.np, grammar, `pp${idx + 1}`, activeRules)
  ]);

  const vpOrdered = grammar.modifiers.adverbPosition === 'before_verb'
    ? [...allAdverbs, ...verbTokens]
    : grammar.modifiers.adverbPosition === 'after_verb'
      ? [...verbTokens, ...allAdverbs]
      : [...verbTokens];
  const trailingAdverbs = grammar.modifiers.adverbPosition === 'clause_final' ? allAdverbs : [];

  const copulaText = includeCopula ? grammar.moodCopulas[mood] : null;
  const copulaTag = mood === 'interrogative' ? '[INT]' : mood === 'subjunctive' ? '[SUBJ]' : '[DECL]';
  const copulaToken = copulaText
    ? makeParticle(copulaId, copulaText, 'copula', 'copula', `${mood} copula ${copulaTag} = "${copulaText}"`)
    : null;

  if (copulaToken) {
    activeRules.add(`Mood copula (${mood}): "${copulaText}"`);
  } else if (includeCopula && mood === 'declarative') {
    activeRules.add('Declarative copula omitted');
  }
  activeRules.add(`Word order: ${grammar.wordOrder.join(' ')}`);

  const constituents = new Map<string, ParsedToken[]>([
    ['verb', vpOrdered],
    ['subject', subjectOrdered],
    ['object', [...objectOrdered, ...ppOrdered]]
  ]);

  const out: ParsedToken[] = [];
  if (copulaToken && grammar.moodCopulas.position === 'clause_initial') {
    out.push(copulaToken);
  }
  for (const part of grammar.wordOrder) {
    const key = part.toLowerCase();
    const items = constituents.get(key);
    if (items) out.push(...items);
    if (copulaToken && grammar.moodCopulas.position === 'after_subject' && key === 'subject') {
      out.push(copulaToken);
    }
  }
  if (copulaToken && grammar.moodCopulas.position === 'clause_final') {
    out.push(copulaToken);
  }
  out.push(...trailingAdverbs);
  return out;
}

export function translateSentence(
  input: string,
  options: { mood?: MoodOption } = {},
  db: DatabaseSync = getDatabase()
): LiveTranslationResult {
  const grammar = resolveGrammarConfig(getGrammarSpec(db));
  const { body, punctuation } = splitTrailingPunctuation(input);

  // Tokenize stripping stray inline punctuation (commas, quotes, semicolons)
  const rawChunks = body.length > 0 ? body.split(/\s+/).filter(Boolean) : [];
  const rawWords: string[] = [];
  const expansionEvents: MorphEvent[] = [];

  for (const chunk of rawChunks) {
    const cleaned = chunk.replace(/^["'“”‘’()[\],;:]+|["'“”‘’()[\],;:]+$/g, '');
    if (!cleaned) continue;
    const lower = cleaned.toLowerCase().replace(/’/g, "'");
    if (CONTRACTIONS[lower]) {
      const parts = CONTRACTIONS[lower];
      expansionEvents.push({
        rule: 'expand_contraction',
        description: `Expanded contraction "${cleaned}" → "${parts.join(' ')}"`,
        tokenIds: [],
        before: cleaned,
        after: parts.join(' ')
      });
      rawWords.push(...parts);
    } else {
      rawWords.push(cleaned);
    }
  }

  // Run compromise NLP tagging across the normalized sentence
  const nlpDoc = nlp(rawWords.join(' '));
  const nlpTermsFlat: Set<string>[] = [];
  const jsonSentences = nlpDoc.json() as { terms?: { tags?: string[] }[] }[];
  for (const s of jsonSentences) {
    for (const term of s.terms ?? []) {
      nlpTermsFlat.push(new Set(term.tags ?? []));
    }
  }

  // Layer 1: Tokenization, Lexicon lookup (manual vs backfilled), POS assignment, and Mood detection
  const layer1Tokens: ParsedToken[] = rawWords.map((raw, idx) => {
    const normalized = raw.toLowerCase();
    const id = `t${idx + 1}`;
    const nlpTags = nlpTermsFlat[idx] ?? new Set<string>();
    const hit = findLexiconWithLemma(raw, db);
    const lexIsManual = Boolean(hit && hit.entry.isOverride && hit.entry.notes !== 'backfilled');
    const lexPos = normalizePos(hit?.entry.pos);

    let pos: TokenRole;
    if (idx === 0 && (AUXILIARIES_Q.has(normalized) || AUXILIARIES_SUBJ.has(normalized))) {
      pos = 'auxiliary';
    } else if (ARTICLES_DEF.has(normalized) || ARTICLES_INDEF.has(normalized)) {
      pos = 'article';
    } else if (CONJUNCTIONS.has(normalized)) {
      pos = 'conjunction';
    } else if (normalized === 'more' || normalized === 'most') {
      pos = 'degree';
    } else if (SYNTHETIC_DEGREE[normalized]) {
      pos = 'adjective';
    } else if (lexIsManual && lexPos) {
      pos = lexPos;
    } else if (PRONOUNS.has(normalized)) {
      pos = 'pronoun';
    } else if (PREPOSITIONS.has(normalized)) {
      pos = 'preposition';
    } else if (BE_FORMS.has(normalized) && !lexIsManual) {
      pos = 'verb';
    } else if (lexPos) {
      pos = lexPos;
    } else {
      pos = guessPosHeuristic(raw, nlpTags);
    }

    return {
      id,
      raw,
      normalized,
      lookupGloss: hit ? hit.matchedGloss : normalized,
      lemma: hit?.viaLemma,
      pos,
      lexiconHit: hit !== null,
      lexiconIsOverride: lexIsManual,
      lexiconNotes: hit?.entry.notes ?? null,
      lexiconPos: hit?.entry.pos ?? null
    };
  });

  // Contextual refinement: a token between `degree` ("more"/"most") and a noun is an adjective
  for (let i = 0; i < layer1Tokens.length - 1; i++) {
    if (layer1Tokens[i].pos === 'degree' && layer1Tokens[i + 1].pos === 'noun') {
      layer1Tokens[i + 1].pos = 'adjective';
    }
  }

  // Contextual refinement: if a clause has no verb, infer one in the SVO slot
  if (!layer1Tokens.some(t => t.pos === 'verb')) {
    const candidateIdx = layer1Tokens.findIndex((t, i) => {
      if (i === 0 || t.pos === 'auxiliary' || t.pos === 'article' || t.pos === 'preposition' || t.pos === 'degree' || t.pos === 'adverb' || t.pos === 'pronoun' || t.pos === 'conjunction') return false;
      const prev = layer1Tokens[i - 1];
      if (prev.pos === 'article' || prev.pos === 'adjective' || prev.pos === 'degree' || prev.pos === 'preposition') return false;
      return true;
    });
    if (candidateIdx !== -1 && layer1Tokens[candidateIdx].pos === 'noun' && !layer1Tokens[candidateIdx].lexiconIsOverride) {
      if (COMMON_VERBS.has(layer1Tokens[candidateIdx].normalized) || !layer1Tokens[candidateIdx].lexiconHit) {
        layer1Tokens[candidateIdx].pos = 'verb';
      }
    }
  }

  // Mood detection
  let mood: SentenceMood = 'declarative';
  let moodReason = 'Default declarative mood (no question or subjunctive marker)';
  const firstNorm = layer1Tokens[0]?.normalized ?? '';
  if (options.mood && options.mood !== 'auto') {
    mood = options.mood;
    moodReason = `Explicit mood override: ${mood}`;
  } else if (punctuation.includes('?') || AUXILIARIES_Q.has(firstNorm)) {
    mood = 'interrogative';
    moodReason = punctuation.includes('?')
      ? 'Detected trailing question mark "?"'
      : `Detected leading interrogative auxiliary "${layer1Tokens[0].raw}"`;
  } else if (AUXILIARIES_SUBJ.has(firstNorm)) {
    mood = 'subjunctive';
    moodReason = `Detected leading subjunctive cue "${layer1Tokens[0].raw}"`;
  } else if (BE_FORMS.has(firstNorm) && punctuation.includes('?')) {
    mood = 'interrogative';
    moodReason = `Detected fronted copula "${layer1Tokens[0].raw}" with "?"`;
  }

  // Layer 2: Morphology, contractions, auxiliaries, infinitives, progressive -ing, synthetic comparatives & degree rewrites
  const events: MorphEvent[] = [...expansionEvents];
  const layer2Tokens: ParsedToken[] = [];
  let skipIdx = 0;
  let isCopular = false;

  if (layer1Tokens.length > 0 && layer1Tokens[0].pos === 'auxiliary') {
    if (mood === 'interrogative' && AUXILIARIES_Q.has(firstNorm)) {
      const cop = grammar.moodCopulas.interrogative ?? '(omitted)';
      events.push({
        rule: 'strip_question_aux',
        description: `Stripped English auxiliary "${layer1Tokens[0].raw}" → interrogative copula "${cop}"`,
        tokenIds: [layer1Tokens[0].id],
        before: layer1Tokens[0].raw,
        after: `[INT: ${cop}]`
      });
      skipIdx = 1;
    } else if (mood === 'subjunctive' && AUXILIARIES_SUBJ.has(firstNorm)) {
      const cop = grammar.moodCopulas.subjunctive ?? '(omitted)';
      events.push({
        rule: 'strip_subjunctive_aux',
        description: `Stripped subjunctive cue "${layer1Tokens[0].raw}" → subjunctive copula "${cop}"`,
        tokenIds: [layer1Tokens[0].id],
        before: layer1Tokens[0].raw,
        after: `[SUBJ: ${cop}]`
      });
      skipIdx = 1;
    }
  }

  for (let i = skipIdx; i < layer1Tokens.length; i++) {
    const tok = layer1Tokens[i];
    const next = layer1Tokens[i + 1];

    // Indefinite article omission note
    if (tok.pos === 'article' && ARTICLES_INDEF.has(tok.normalized) && !grammar.articles.indefinite) {
      events.push({
        rule: 'omit_indefinite_article',
        description: `Omitted indefinite article "${tok.raw}" (no indefinite article in Gan grammar)`,
        tokenIds: [tok.id],
        before: tok.raw,
        after: '∅'
      });
      continue;
    }

    // Infinitival "to + VERB" (e.g. "want to see" → serial verb "want see")
    if (tok.normalized === 'to' && next && (next.pos === 'verb' || COMMON_VERBS.has(next.normalized))) {
      events.push({
        rule: 'infinitive_marker',
        description: `Stripped infinitive marker "to" before verb "${next.raw}"`,
        tokenIds: [tok.id, next.id],
        before: `to ${next.raw}`,
        after: next.raw
      });
      layer2Tokens.push({ ...next, pos: 'verb' });
      i += 1;
      continue;
    }

    // Progressive "be + V-ing" (e.g. "am walking" → "walking")
    if (BE_FORMS.has(tok.normalized) && next && next.normalized.endsWith('ing') && next.normalized.length > 4) {
      const manualStem = findManualVerbStem(next.normalized, db);
      const ingSuffix = getActiveSuffixReplacement('ing', db);
      events.push({
        rule: 'progressive_aspect',
        description: `Stripped progressive auxiliary "${tok.raw}" before participle "${next.raw}"`,
        tokenIds: [tok.id, next.id],
        before: `${tok.raw} ${next.raw}`,
        after: manualStem && ingSuffix ? `${manualStem.entry.phonemic}${ingSuffix}` : next.raw
      });
      layer2Tokens.push({
        ...next,
        pos: 'verb',
        lookupGloss: manualStem ? manualStem.lemma : next.lookupGloss,
        lemma: manualStem ? manualStem.lemma : next.lemma,
        affixSuffix: manualStem && ingSuffix ? ingSuffix : undefined,
        lexiconHit: manualStem ? true : next.lexiconHit,
        lexiconIsOverride: manualStem ? true : next.lexiconIsOverride
      });
      i += 1;
      continue;
    }

    // English "be" copula (non-progressive, non-manual override) -> Gan mood copula (∅ / eb / at)
    if (BE_FORMS.has(tok.normalized) && !tok.lexiconIsOverride) {
      const cop = grammar.moodCopulas[mood];
      const tag = mood === 'interrogative' ? 'INT' : mood === 'subjunctive' ? 'SUBJ' : 'DECL';
      events.push({
        rule: 'english_copula_be',
        description: `Replaced English copula "${tok.raw}" with Gan ${mood} copula (${cop ?? 'omitted'})`,
        tokenIds: [tok.id],
        before: tok.raw,
        after: cop ? `[${tag}: ${cop}]` : '∅ (declarative)'
      });
      isCopular = true;
      continue;
    }

    // Standalone V-ing matching a manual verb stem + active -ing suffix rule
    if (tok.normalized.endsWith('ing') && tok.normalized.length > 4 && !tok.lexiconIsOverride) {
      const manualStem = findManualVerbStem(tok.normalized, db);
      const ingSuffix = getActiveSuffixReplacement('ing', db);
      if (manualStem && ingSuffix) {
        events.push({
          rule: 'pattern_suffix_ing',
          description: `Matched manual verb stem "${manualStem.lemma}" + suffix pattern "-ing → -${ingSuffix}"`,
          tokenIds: [tok.id],
          before: tok.raw,
          after: `${manualStem.lemma}+-${ingSuffix}`
        });
        layer2Tokens.push({
          ...tok,
          pos: 'verb',
          lookupGloss: manualStem.lemma,
          lemma: manualStem.lemma,
          affixSuffix: ingSuffix,
          lexiconHit: true,
          lexiconIsOverride: true
        });
        continue;
      }
    }

    // Synthetic comparative / superlative (e.g. "redder" → "tso-red", "coldest" → "tsola-cold")
    const synth = SYNTHETIC_DEGREE[tok.normalized];
    if (synth && !tok.lexiconIsOverride) {
      const isSuper = synth.degree === 'superlative';
      const prefix = isSuper ? grammar.degree.superlativePrefix : grammar.degree.comparativePrefix;
      events.push({
        rule: isSuper ? 'synthetic_superlative' : 'synthetic_comparative',
        description: `Decomposed "${tok.raw}" → "${prefix}${synth.base}"`,
        tokenIds: [tok.id],
        before: tok.raw,
        after: `${prefix}${synth.base}`
      });
      layer2Tokens.push({
        ...tok,
        raw: synth.base,
        normalized: synth.base,
        lookupGloss: synth.base,
        pos: 'adjective',
        degree: synth.degree,
        degreePrefix: prefix,
        degreeSourceText: tok.raw
      });
      continue;
    }

    // Analytic comparative / superlative ("more + adj", "most + adj")
    if (tok.pos === 'degree' && next) {
      const isSuper = tok.normalized === 'most';
      const prefix = isSuper ? grammar.degree.superlativePrefix : grammar.degree.comparativePrefix;
      const degree = isSuper ? 'superlative' : 'comparative';
      const targetPos: TokenRole = next.pos === 'adverb' ? 'adverb' : 'adjective';
      events.push({
        rule: isSuper ? 'superlative_prefix' : 'comparative_prefix',
        description: `"${tok.raw} ${next.raw}" → prefix "${prefix}" on "${next.raw}"`,
        tokenIds: [tok.id, next.id],
        before: `${tok.raw} ${next.raw}`,
        after: `${prefix}${next.raw}`
      });
      layer2Tokens.push({
        ...next,
        pos: targetPos,
        degree,
        degreePrefix: prefix,
        degreeSourceText: tok.raw
      });
      i += 1;
      continue;
    }

    // Record lemmatization event if inflection resolved to a manual override
    if (tok.lemma && tok.lexiconIsOverride) {
      events.push({
        rule: 'lemmatize_override',
        description: `Lemmatized "${tok.raw}" → manual lexicon entry "${tok.lookupGloss}"`,
        tokenIds: [tok.id],
        before: tok.raw,
        after: tok.lookupGloss
      });
    }

    layer2Tokens.push({ ...tok });
  }

  // Layer 3: Split coordinate clauses on conjunctions (and/but/or) when both sides contain verbs
  const activeRules = new Set<string>();
  const clauses: { tokens: ParsedToken[]; conj?: ParsedToken }[] = [];
  let cur: ParsedToken[] = [];
  for (let i = 0; i < layer2Tokens.length; i++) {
    const tok = layer2Tokens[i];
    if (tok.pos === 'conjunction') {
      const rightHasVerb = layer2Tokens.slice(i + 1).some(t => t.pos === 'verb');
      const leftHasVerb = cur.some(t => t.pos === 'verb');
      if (leftHasVerb && rightHasVerb) {
        clauses.push({ tokens: cur, conj: { ...tok, slot: 'conj' } });
        cur = [];
        activeRules.add(`Multi-clause split on "${tok.raw}"`);
        continue;
      }
    }
    cur.push(tok);
  }
  clauses.push({ tokens: cur });

  const reordered: ParsedToken[] = [];
  clauses.forEach((clause, idx) => {
    reordered.push(...reorderSingleClause(
      clause.tokens,
      mood,
      idx === 0,
      grammar,
      activeRules,
      idx === 0 ? 'copula' : `copula-${idx + 1}`,
      isCopular
    ));
    if (clause.conj) {
      reordered.push(clause.conj);
    }
  });

  // Layer 4: Lexical, Pattern, Grammar & Cypher resolution trace
  const layer4Tokens: Layer4Token[] = reordered.map(tok => {
    const prefix = tok.degreePrefix ?? null;
    const suffix = tok.affixSuffix ?? null;

    if (tok.pos === 'copula') {
      return {
        tokenId: tok.id,
        gloss: tok.lookupGloss,
        displayGloss: mood === 'interrogative' ? '[INT]' : '[SUBJ]',
        role: tok.pos,
        slot: tok.slot ?? 'copula',
        source: 'grammar',
        isBackfilled: false,
        degreePrefix: null,
        affixSuffix: null,
        baseInput: tok.raw,
        basePhonemic: tok.lookupGloss,
        phonemic: tok.lookupGloss,
        scriptFormOverride: null,
        cypherTrace: null
      };
    }

    if (tok.pos === 'article' && (tok.lookupGloss === grammar.articles.definite || tok.lookupGloss === grammar.articles.indefinite)) {
      return {
        tokenId: tok.id,
        gloss: tok.lookupGloss,
        displayGloss: tok.raw.toLowerCase(),
        role: tok.pos,
        slot: tok.slot ?? 'article',
        source: 'grammar',
        isBackfilled: false,
        degreePrefix: null,
        affixSuffix: null,
        baseInput: tok.raw,
        basePhonemic: tok.lookupGloss,
        phonemic: tok.lookupGloss,
        scriptFormOverride: null,
        cypherTrace: null
      };
    }

    const hit = queryLexicon(tok.lookupGloss, db);
    const isManual = Boolean(hit && hit.entry.isOverride && hit.entry.notes !== 'backfilled');
    if (hit && isManual) {
      const fullPhonemic = `${prefix ?? ''}${hit.entry.phonemic}${suffix ?? ''}`;
      return {
        tokenId: tok.id,
        gloss: hit.matchedGloss,
        displayGloss: prefix
          ? `${tok.degree === 'superlative' ? 'most' : 'more'}-${hit.matchedGloss}`
          : suffix ? `${hit.matchedGloss}-${suffix}` : hit.matchedGloss,
        role: tok.pos,
        slot: tok.slot ?? tok.pos,
        source: 'manual',
        isBackfilled: false,
        degreePrefix: prefix,
        affixSuffix: suffix,
        baseInput: tok.normalized,
        basePhonemic: hit.entry.phonemic,
        phonemic: fullPhonemic,
        scriptFormOverride: (prefix || suffix) ? null : hit.entry.scriptForm,
        cypherTrace: null
      };
    }

    const isBackfilled = Boolean(hit && (hit.entry.notes === 'backfilled' || !hit.entry.isOverride));
    const trace = traceCypherForm(tok.normalized, tok.pos, db);
    const fullPhonemic = `${prefix ?? ''}${trace.output}`;
    const hasAffixOrRegex = trace.tiers.some(tier =>
      tier.spans.some(s => s.rule && (s.rule.ruleType === 'prefix' || s.rule.ruleType === 'suffix')) ||
      tier.soundChanges.some(sc => sc.spans.some(s => s.rule !== null))
    );
    return {
      tokenId: tok.id,
      gloss: tok.normalized,
      displayGloss: prefix ? `${tok.degree === 'superlative' ? 'most' : 'more'}-${tok.normalized}` : tok.normalized,
      role: tok.pos,
      slot: tok.slot ?? tok.pos,
      source: hasAffixOrRegex ? 'pattern' : 'cypher',
      isBackfilled,
      degreePrefix: prefix,
      affixSuffix: suffix,
      baseInput: tok.normalized,
      basePhonemic: trace.output,
      phonemic: fullPhonemic,
      scriptFormOverride: null,
      cypherTrace: trace
    };
  });

  // Provenance / accuracy metrics
  let manualUnits = 0;
  let grammarUnits = 0;
  let patternUnits = 0;
  let cypherUnits = 0;
  let backfilledWords = 0;
  let oovWords = 0;

  for (const t of layer4Tokens) {
    if (t.degreePrefix) grammarUnits += 1;
    if (t.affixSuffix) patternUnits += 1;
    if (t.source === 'manual') {
      manualUnits += 1;
    } else if (t.source === 'grammar') {
      grammarUnits += 1;
    } else if (t.source === 'pattern') {
      patternUnits += 1;
      if (t.isBackfilled) backfilledWords += 1;
      else oovWords += 1;
    } else {
      cypherUnits += 1;
      if (t.isBackfilled) backfilledWords += 1;
      else oovWords += 1;
    }
  }
  // Credit structural morphology events (auxiliary stripping, degree, contraction, lemmatization)
  const totalUnits = manualUnits + grammarUnits + patternUnits + cypherUnits;
  const pct = (n: number) => totalUnits === 0 ? 0 : Math.round((n / totalUnits) * 100);
  const manualPct = pct(manualUnits);
  const grammarPct = pct(grammarUnits);
  const patternPct = pct(patternUnits);
  const cypherPct = pct(cypherUnits);
  const metrics: TranslationMetrics = {
    totalUnits,
    manualUnits,
    grammarUnits,
    patternUnits,
    cypherUnits,
    backfilledWords,
    oovWords,
    manualPct,
    grammarPct,
    patternPct,
    cypherPct,
    nonCypherPct: totalUnits === 0 ? 0 : Math.round(((manualUnits + grammarUnits + patternUnits) / totalUnits) * 100)
  };

  // Layer 5: Orthography span trace & surface formatting
  const layer5Tokens: Layer5Token[] = layer4Tokens.map(tok => {
    if (tok.scriptFormOverride !== null) {
      return {
        tokenId: tok.tokenId,
        role: tok.role,
        slot: tok.slot,
        phonemic: tok.phonemic,
        script: tok.scriptFormOverride,
        scriptFormOverride: tok.scriptFormOverride,
        warnings: [],
        spans: [{
          phonemicStart: 0,
          phonemicEnd: tok.phonemic.length,
          phonemicText: tok.phonemic,
          scriptStart: 0,
          scriptEnd: tok.scriptFormOverride.length,
          scriptText: tok.scriptFormOverride,
          rule: null
        }]
      };
    }
    const enc = traceEncode(tok.phonemic, db);
    return {
      tokenId: tok.tokenId,
      role: tok.role,
      slot: tok.slot,
      phonemic: tok.phonemic,
      script: enc.script,
      scriptFormOverride: null,
      warnings: enc.warnings,
      spans: enc.spans
    };
  });

  const joinedPhonemic = layer4Tokens.map(t => t.phonemic).join(' ') + punctuation;
  const surface = joinedPhonemic.length > 0
    ? joinedPhonemic.charAt(0).toUpperCase() + joinedPhonemic.slice(1)
    : '';
  const interlinearGloss = layer4Tokens.map(t => t.displayGloss).join(' ');

  const wholeScriptTrace = traceEncode(joinedPhonemic, db);
  const allScript = layer5Tokens.every(t => t.scriptFormOverride === null)
    ? wholeScriptTrace.script
    : layer5Tokens.map(t => t.script).join(' ') + punctuation;
  const orthoWarnings = layer5Tokens.every(t => t.scriptFormOverride === null)
    ? wholeScriptTrace.warnings
    : layer5Tokens.flatMap(t => t.warnings);

  return {
    input,
    punctuation,
    mood,
    moodReason,
    grammar,
    surface,
    phonemic: joinedPhonemic,
    script: allScript,
    interlinearGloss,
    orthoWarnings,
    metrics,
    layer1: {
      tokens: layer1Tokens,
      mood,
      moodReason,
      punctuation
    },
    layer2: {
      events,
      tokens: layer2Tokens
    },
    layer3: {
      activeRules: [...activeRules],
      tokens: reordered
    },
    layer4: {
      tokens: layer4Tokens
    },
    layer5: {
      tokens: layer5Tokens,
      spans: wholeScriptTrace.spans,
      warnings: orthoWarnings
    }
  };
}
