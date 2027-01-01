import nlp from 'compromise';
import { traceCypherForm, type CypherTrace } from '../core/cypher.js';
import { getGrammarSpec, resolveGrammarConfig, validateSentence, type ResolvedGrammarConfig } from '../core/grammar.js';
import { findEntry, queryLexiconEntry, resolveWord } from '../core/lexicon.js';
import { hasRuleFor, realizeWord, type Feature, type FeatureOutcome, type Morpheme } from '../core/morphology.js';
import { encode, traceEncode, type OrthoEncodeSpan } from '../core/orthography.js';
import { applyPhraseRules, toIpa, type SoundRuleStep } from '../core/phonology.js';
import type { ConlangStore } from '../core/store.js';
import type { NpSlot, PronounForm, ResolvedToken } from '../core/types.js';
import {
  analyzeEnglish,
  DEMONSTRATIVES,
  isNumeralWord,
  POSSESSIVE_DETERMINERS,
  pronounFeatures,
  type NlpTerm
} from './english.js';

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
  | 'particle'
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
  /** Grammatical features detected on the English side (feature-analysis mode). */
  features?: Feature[];
  /** English dictionary form, when the word is inflected. */
  englishLemma?: string;
  npRole?: 'demonstrative' | 'possessor' | 'numeral' | 'wh';
  /** A position with no word of its own (omitted copula) that can still host particles. */
  zero?: boolean;
  /** Stands where an English "is/was" was read; removed again before word order is applied. */
  copulaMarker?: boolean;
  /** Literal target-language form supplied by the grammar (linkers). */
  literal?: string;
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
  /** Stem and affixes after morphology rules (feature-analysis mode). */
  morphemes?: Morpheme[];
  /** What happened to each grammatical feature on this word. */
  featureOutcomes?: FeatureOutcome[];
  /** Sound rules that changed this word. */
  soundSteps?: SoundRuleStep[];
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
  /** IPA transcription from the phoneme inventory; null when no inventory is defined. */
  ipa: string | null;
  script: string;
  interlinearGloss: string;
  orthoWarnings: string[];
  /** Problems in user-entered rules (bad patterns, unknown classes). */
  ruleErrors: string[];
  /** Marked features that no rule expressed, e.g. "tense=past on verb". A to-do list for the grammar. */
  unmarkedFeatures: string[];
  /** Phrase-level sound rules that changed the sentence. */
  phraseSteps: SoundRuleStep[];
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

export function translateGlossesToConlang(glosses: string[], store: ConlangStore): {
  phonemic: string; script: string; tokens: ResolvedToken[]; grammarIssues: string[]; orthoWarnings: string[];
} {
  const phrase = glosses.length > 1 ? findEntry(glosses.join(' '), undefined, store) : undefined;
  const tokens = phrase?.isOverride ? [phrase] : glosses.map(gloss => resolveWord(gloss, undefined, store));
  const { issues } = validateSentence(tokens);
  const phonemic = tokens.map(token => token.phonemic).join(' ');
  if (tokens.every(token => token.scriptForm === null)) {
    const result = encode(phonemic, store);
    return { phonemic, script: result.script, tokens, grammarIssues: issues, orthoWarnings: result.warnings };
  }
  const encoded = tokens.map(token => {
    if (token.scriptForm !== null) return { script: token.scriptForm, warnings: [] as string[] };
    return encode(token.phonemic, store);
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

function queryLexicon(gloss: string, store: ConlangStore): LexLookup | null {
  const hit = queryLexiconEntry(gloss, store);
  if (!hit) return null;
  return {
    entry: {
      gloss: hit.entry.gloss,
      phonemic: hit.entry.phonemic,
      scriptForm: hit.entry.scriptForm,
      pos: hit.entry.pos,
      source: hit.entry.source,
      isOverride: hit.entry.isOverride,
      notes: hit.entry.notes
    },
    matchedGloss: hit.matchedGloss
  };
}

function findLexiconWithLemma(raw: string, store: ConlangStore): LexLookup | null {
  const lower = raw.toLowerCase();
  const direct = queryLexicon(raw, store);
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
    const hit = queryLexicon(cand, store);
    if (hit && hit.entry.isOverride && hit.entry.notes !== 'backfilled') {
      return { ...hit, viaLemma: cand };
    }
  }

  return direct;
}

function findManualVerbStem(ingWord: string, store: ConlangStore): { lemma: string; entry: ResolvedToken } | null {
  const lower = ingWord.toLowerCase();
  if (!lower.endsWith('ing') || lower.length <= 4) return null;
  const stem = lower.slice(0, -3);
  const cands = [stem, `${stem}e`];
  if (stem.length >= 2 && stem[stem.length - 1] === stem[stem.length - 2]) {
    cands.push(stem.slice(0, -1));
  }
  for (const c of cands) {
    const hit = queryLexicon(c, store);
    if (hit && hit.entry.isOverride && hit.entry.notes !== 'backfilled' && normalizePos(hit.entry.pos) === 'verb') {
      return { lemma: c, entry: hit.entry };
    }
  }
  return null;
}

function getActiveSuffixReplacement(pattern: string, store: ConlangStore): string | null {
  const rule = [...store.cypherRules]
    .filter(r => r.enabled && r.ruleType === 'suffix' && r.pattern === pattern)
    .sort((a, b) => a.priority - b.priority || a.id - b.id)[0];
  return rule ? rule.replacement : null;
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

function npSlotOf(tok: ParsedToken): NpSlot {
  if (tok.npRole === 'possessor') return 'possessor';
  if (tok.npRole === 'numeral') return 'numeral';
  if (tok.npRole === 'demonstrative') return 'demonstrative';
  if (tok.pos === 'article') {
    return ARTICLES_DEF.has(tok.normalized) || ARTICLES_INDEF.has(tok.normalized) ? 'article' : 'demonstrative';
  }
  if (tok.pos === 'adjective' || tok.pos === 'degree') return 'adjective';
  return 'noun';
}

const NP_SLOT_SUFFIX: Record<NpSlot, string> = {
  article: 'art',
  demonstrative: 'det',
  possessor: 'poss',
  numeral: 'num',
  adjective: 'adj',
  noun: 'noun'
};

/** The part of speech a word counts as when Word forms rules are chosen for it. */
function rulePos(tok: ParsedToken): string {
  if (tok.pos === 'degree') return 'adjective';
  // "my", "your", "their" stand in the article position in English but are pronouns.
  if (tok.npRole === 'possessor' && POSSESSIVE_DETERMINERS.has(tok.normalized)) return 'pronoun';
  return tok.pos;
}

const CLAUSE_LINKERS = new Set(['when', 'while', 'if', 'because', 'although', 'though', 'since', 'before', 'after', 'until', 'unless', 'that', 'so']);

function caseOfSlot(slot: string | undefined): 'subject' | 'object' | 'indirect' | 'oblique' | 'possessor' | null {
  if (!slot) return null;
  if (slot.includes('.poss')) return 'possessor';
  if (slot.startsWith('subject')) return 'subject';
  if (slot.startsWith('object')) return 'object';
  if (slot.startsWith('indirect')) return 'indirect';
  if (slot.startsWith('pp')) return 'oblique';
  return null;
}

function withFeatures(tok: ParsedToken, features: Feature[]): ParsedToken {
  if (features.length === 0) return tok;
  const merged = [...(tok.features ?? [])];
  for (const f of features) {
    if (!merged.some(e => e.category === f.category)) merged.push(f);
  }
  return { ...tok, features: merged };
}

/** A feature that is only tracked when some rule can express it (keeps the trace free of defaults). */
function optionalFeature(
  grammar: ResolvedGrammarConfig,
  category: string,
  value: string,
  pos: string,
  source: Feature['source']
): Feature[] {
  if (!grammar.featureAnalysis) return [];
  return hasRuleFor({ category, value }, pos, grammar.morphology) ? [{ category, value, source }] : [];
}

function makeParticleToken(id: string, form: string, slot: string, ruleNote: string): ParsedToken {
  return {
    id,
    raw: form,
    normalized: form.toLowerCase(),
    lookupGloss: form,
    pos: 'particle',
    lexiconHit: false,
    lexiconIsOverride: false,
    lexiconNotes: null,
    lexiconPos: 'particle',
    slot,
    ruleNote,
    literal: form
  };
}

function orderNp(
  tokens: ParsedToken[],
  grammar: ResolvedGrammarConfig,
  slotPrefix: string,
  activeRules: Set<string>
): ParsedToken[] {
  if (tokens.length === 0) return [];
  const caseValue = caseOfSlot(slotPrefix);
  const caseFeature = (pos: string): Feature[] =>
    caseValue ? optionalFeature(grammar, 'case', caseValue, pos, 'syntax') : [];

  if (tokens.length === 1 && tokens[0].pos === 'pronoun') {
    return [withFeatures({ ...tokens[0], slot: slotPrefix }, caseFeature('pronoun'))];
  }

  // A possessor phrase ending in an 's noun: [the old man's] dog
  let possessorGroup: ParsedToken[] = [];
  let rest = tokens;
  let possIdx = -1;
  for (let i = tokens.length - 2; i >= 0; i--) {
    if (tokens[i].npRole === 'possessor' && tokens[i].pos === 'noun') { possIdx = i; break; }
  }
  if (possIdx !== -1) {
    const inner = tokens.slice(0, possIdx + 1).map((t, i) => (i === possIdx ? { ...t, npRole: undefined } : t));
    possessorGroup = orderNp(inner, grammar, `${slotPrefix}.poss`, activeRules);
    rest = tokens.slice(possIdx + 1);
  }

  const buckets: Record<NpSlot, ParsedToken[]> = {
    article: [], demonstrative: [], possessor: [], numeral: [], adjective: [], noun: []
  };
  let definiteness: 'definite' | 'indefinite' | null = null;
  for (const tok of rest) {
    const slot = npSlotOf(tok);
    if (slot === 'article') {
      if (buckets.article.length > 0) continue;
      const isDef = ARTICLES_DEF.has(tok.normalized);
      definiteness = isDef ? 'definite' : 'indefinite';
      const word = isDef ? grammar.articles.definite : grammar.articles.indefinite;
      if (word) {
        buckets.article.push({
          ...tok,
          lookupGloss: word,
          definiteness,
          slot: `${slotPrefix}.art`,
          ruleNote: `${definiteness} article → "${word}"`
        });
        activeRules.add(`Article "${word}" in noun phrase`);
      }
      continue;
    }
    if (slot === 'adjective') {
      buckets.adjective.push({
        ...tok,
        slot: `${slotPrefix}.adj`,
        ruleNote: tok.degreePrefix ? `${tok.degree} "${tok.degreePrefix}"` : undefined
      });
      continue;
    }
    buckets[slot].push({ ...tok, slot: `${slotPrefix}.${NP_SLOT_SUFFIX[slot]}` });
  }

  // Head noun features: case from position, definiteness from the English article.
  buckets.noun = buckets.noun.map(n => withFeatures(n, [
    ...caseFeature('noun'),
    ...(definiteness ? optionalFeature(grammar, 'definiteness', definiteness, 'noun', 'syntax') : [])
  ]));
  buckets.possessor = buckets.possessor.map(p => withFeatures(p, optionalFeature(grammar, 'case', 'possessor', rulePos(p), 'syntax')));

  // Agreement: copy the head noun's features onto its modifiers.
  const head = buckets.noun[buckets.noun.length - 1];
  if (head && grammar.featureAnalysis) {
    const targetsOf: Record<string, NpSlot[]> = {
      adjective: ['adjective'],
      article: ['article'],
      demonstrative: ['demonstrative'],
      numeral: ['numeral']
    };
    for (const rule of grammar.agreementRules) {
      const headFeatures = (head.features ?? []).filter(f => f.category === rule.feature);
      if (headFeatures.length === 0) continue;
      for (const target of rule.targets) {
        for (const slot of targetsOf[target] ?? []) {
          buckets[slot] = buckets[slot].map(t => withFeatures(t, headFeatures
            .filter(f => hasRuleFor(f, t.pos === 'degree' ? 'adjective' : t.pos, grammar.morphology))
            .map(f => ({ ...f, source: 'agreement' as const }))));
        }
      }
      activeRules.add(`Agreement in ${rule.feature}: ${rule.targets.join(', ')}`);
    }
  }

  const order = grammar.nounPhraseOrder;
  if (buckets.adjective.length > 0 && buckets.noun.length > 0) {
    activeRules.add(order.indexOf('adjective') > order.indexOf('noun') ? 'Adjectives follow noun' : 'Adjectives precede noun');
  }

  const possessors = [...possessorGroup, ...buckets.possessor];
  const linker = grammar.syntax.possessorLinker;
  const out: ParsedToken[] = [];
  for (const slot of order) {
    if (slot === 'possessor') {
      if (possessors.length === 0) continue;
      const link = linker && buckets.noun.length > 0
        ? [makeParticleToken(`${possessors[0].id}-link`, linker, `${slotPrefix}.link`, `possessor linker "${linker}"`)]
        : [];
      if (link.length > 0) activeRules.add(`Possessor linker "${linker}"`);
      const possessorFirst = order.indexOf('possessor') < order.indexOf('noun');
      out.push(...(possessorFirst ? [...possessors, ...link] : [...link, ...possessors]));
      continue;
    }
    out.push(...buckets[slot]);
  }
  return out;
}

function readNpFrom(tokens: ParsedToken[], start: number, absorbTrailingAdj = true): { np: ParsedToken[]; next: number } {
  if (start >= tokens.length) return { np: [], next: start };
  const first = tokens[start];
  if (first.pos === 'pronoun') {
    return { np: [first], next: start + 1 };
  }
  const np: ParsedToken[] = [];
  let i = start;
  for (;;) {
    while (i < tokens.length && tokens[i].pos === 'article') {
      np.push(tokens[i++]);
    }
    while (i < tokens.length && (tokens[i].pos === 'adjective' || tokens[i].pos === 'degree')) {
      np.push(tokens[i++]);
    }
    if (i < tokens.length && tokens[i].pos === 'noun') {
      const noun = tokens[i++];
      np.push(noun);
      // "the man's dog": keep reading the possessed noun phrase.
      if (noun.npRole === 'possessor' && i < tokens.length && ['article', 'adjective', 'degree', 'noun'].includes(tokens[i].pos)) continue;
      if (absorbTrailingAdj) {
        while (i < tokens.length && tokens[i].pos === 'adjective') {
          np.push(tokens[i++]);
        }
      }
    }
    break;
  }
  if (np.length === 0) {
    np.push(tokens[i++]);
  }
  return { np, next: i };
}

type ClauseOptions = {
  mood: SentenceMood;
  includeCopula: boolean;
  copulaId: string;
  isCopular: boolean;
  /** Features carried by an English copula ("was not" → past, negative). */
  copulaFeatures: Feature[];
};

/** Person and number of a subject noun phrase, for verb agreement. */
function subjectAgreement(subject: ParsedToken[]): string | null {
  if (subject.length === 0) return null;
  if (subject.length === 1 && subject[0].pos === 'pronoun') {
    const pf = pronounFeatures(subject[0].normalized);
    return pf ? `${pf.person}${pf.number}` : '3sg';
  }
  if (subject.some(t => t.pos === 'conjunction')) return '3pl';
  const head = [...subject].reverse().find(t => t.pos === 'noun' && t.npRole !== 'possessor');
  const plural = head?.features?.some(f => f.category === 'number' && f.value === 'plural');
  return plural ? '3pl' : '3sg';
}

function reorderSingleClause(
  clauseTokens: ParsedToken[],
  grammar: ResolvedGrammarConfig,
  activeRules: Set<string>,
  options: ClauseOptions
): ParsedToken[] {
  const { mood, includeCopula, copulaId, isCopular, copulaFeatures } = options;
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

  const copulaTag = mood === 'interrogative' ? '[INT]' : mood === 'subjunctive' ? '[SUBJ]' : '[DECL]';
  // Only personal pronouns can be left out: "who", "what", "this" and "that" carry meaning of their own.
  const dropSubject = (subjectRaw: ParsedToken[]) => {
    if (!grammar.syntax.dropSubjectPronouns || subjectRaw.length !== 1) return false;
    const tok = subjectRaw[0];
    if (tok.pos !== 'pronoun' || tok.npRole) return false;
    const pf = pronounFeatures(tok.normalized);
    return Boolean(pf) && (pf!.inherentCase === 'subject' || pf!.inherentCase === null);
  };
  const hostFeatures = (subjectRaw: ParsedToken[], pos: 'verb' | 'copula'): Feature[] => {
    const features: Feature[] = [];
    const agreement = subjectAgreement(subjectRaw);
    if (agreement) features.push(...optionalFeature(grammar, 'agreement', agreement, pos, 'agreement'));
    if (mood !== 'declarative') features.push(...optionalFeature(grammar, 'mood', mood, pos, 'syntax'));
    return features;
  };
  const orderPp = (prep: ParsedToken, np: ParsedToken[], slotPrefix: string): ParsedToken[] => {
    const ordered = orderNp(np, grammar, slotPrefix, activeRules);
    if (grammar.syntax.adpositionPosition === 'after_np') {
      activeRules.add('Adpositions follow their noun phrase');
      return [...ordered, prep];
    }
    return [prep, ...ordered];
  };

  const verbIdx = clauseTokens.findIndex(t => t.pos === 'verb');
  if (verbIdx === -1) {
    if (isCopular && clauseTokens.length >= 1) {
      const { np: subjectRaw, next } = readNpFrom(clauseTokens, 0, false);
      const predicateRaw = clauseTokens.slice(next);
      const subjectOrdered = dropSubject(subjectRaw) ? [] : orderNp(subjectRaw, grammar, 'subject', activeRules);
      const predicateOrdered = predicateRaw.length > 0 && predicateRaw.every(t => t.pos === 'adjective' || t.pos === 'degree' || t.pos === 'adverb')
        ? predicateRaw.map(t => ({ ...t, slot: 'predicate' }))
        : orderNp(predicateRaw, grammar, 'predicate', activeRules);

      const copulaText = includeCopula ? grammar.moodCopulas[mood] : null;
      const features = [...copulaFeatures, ...hostFeatures(subjectRaw, 'copula')];
      let copulaToken: ParsedToken | null = copulaText
        ? makeParticle(copulaId, copulaText, 'copula', 'copula', `${mood} copula ${copulaTag} = "${copulaText}"`)
        : null;
      if (!copulaToken && features.length > 0) {
        copulaToken = { ...makeParticle(copulaId, '∅', 'copula', 'copula', 'omitted copula (carries features only)'), zero: true };
      }
      if (copulaToken) copulaToken = withFeatures(copulaToken, features);

      if (copulaText) {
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
        const prep = { ...clauseTokens[i], slot: 'prep' };
        i += 1;
        const { np, next } = readNpFrom(clauseTokens, i);
        chunks.push(...orderPp(prep, np, 'pp'));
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
  const verbTokens: ParsedToken[] = [withFeatures({ ...clauseTokens[verbIdx], slot: 'verb' }, hostFeatures(subjectRaw, 'verb'))];
  let afterIdx = verbIdx + 1;
  while (afterIdx < clauseTokens.length && clauseTokens[afterIdx].pos === 'verb') {
    verbTokens.push({ ...clauseTokens[afterIdx++], slot: 'verb' });
  }

  const postAdverbs: ParsedToken[] = [];
  while (afterIdx < clauseTokens.length && clauseTokens[afterIdx].pos === 'adverb') {
    postAdverbs.push(clauseTokens[afterIdx++]);
  }
  const restTokens = clauseTokens.slice(afterIdx);
  let objectRaw: ParsedToken[] = [];
  let indirectRaw: ParsedToken[] = [];
  const ppChunks: { prep: ParsedToken; np: ParsedToken[] }[] = [];
  let ri = 0;
  while (ri < restTokens.length && restTokens[ri].pos !== 'preposition') {
    objectRaw.push(restTokens[ri++]);
  }
  if (grammar.featureAnalysis) {
    // "give me the ball": two noun phrases after the verb are recipient + thing given.
    const phrases: ParsedToken[][] = [];
    const strayAdverbs: ParsedToken[] = [];
    for (let oi = 0; oi < objectRaw.length;) {
      if (objectRaw[oi].pos === 'adverb') {
        strayAdverbs.push(objectRaw[oi++]);
        continue;
      }
      const { np, next } = readNpFrom(objectRaw, oi);
      phrases.push(np);
      oi = next;
    }
    // A noun compound ("apple tree", "ice cream") also reads as two phrases, so a recipient is
    // only assumed when it is a pronoun or when the second phrase opens with its own determiner.
    const startsOwnPhrase = (p: ParsedToken[]) =>
      p[0].pos === 'article' || p[0].pos === 'pronoun' || Boolean(p[0].npRole);
    const isRecipientPronoun = (p: ParsedToken[]) =>
      p.length === 1 && p[0].pos === 'pronoun' && !p[0].npRole && pronounFeatures(p[0].normalized) !== null;
    if (
      phrases.length >= 2 &&
      !phrases.some(p => p.some(t => t.pos === 'conjunction')) &&
      (isRecipientPronoun(phrases[0]) || startsOwnPhrase(phrases[1]))
    ) {
      indirectRaw = phrases[0];
      objectRaw = phrases.slice(1).flat();
      activeRules.add('Two objects: recipient + thing given');
    } else {
      objectRaw = phrases.flat();
    }
    postAdverbs.push(...strayAdverbs);
  }
  while (ri < restTokens.length) {
    const prep = { ...restTokens[ri++], slot: 'prep' };
    const { np, next } = readNpFrom(restTokens, ri);
    ppChunks.push({ prep, np });
    ri = next;
  }

  const allAdverbs = [...preAdverbs, ...postAdverbs].map(a => ({
    ...a,
    slot: 'adverb',
    ruleNote: grammar.modifiers.adverbPosition === 'after_verb' ? 'adverb follows verb' : grammar.modifiers.adverbPosition
  }));
  if (allAdverbs.length > 0) {
    activeRules.add(`Adverbs: ${grammar.modifiers.adverbPosition.replace('_', ' ')}`);
  }

  const subjectOrdered = dropSubject(subjectRaw) ? [] : orderNp(subjectRaw, grammar, 'subject', activeRules);
  if (dropSubject(subjectRaw)) activeRules.add('Subject pronoun dropped');
  const objectOrdered = orderNp(objectRaw, grammar, 'object', activeRules);
  const indirectOrdered = orderNp(indirectRaw, grammar, 'indirect', activeRules);
  const ppOrdered = ppChunks.flatMap((chunk, idx) => orderPp(chunk.prep, chunk.np, `pp${idx + 1}`));

  const vpOrdered = grammar.modifiers.adverbPosition === 'before_verb'
    ? [...allAdverbs, ...verbTokens]
    : grammar.modifiers.adverbPosition === 'after_verb'
      ? [...verbTokens, ...allAdverbs]
      : [...verbTokens];
  const trailingAdverbs = grammar.modifiers.adverbPosition === 'clause_final' ? allAdverbs : [];

  const copulaText = includeCopula ? grammar.moodCopulas[mood] : null;
  let copulaToken: ParsedToken | null = copulaText
    ? makeParticle(copulaId, copulaText, 'copula', 'copula', `${mood} copula ${copulaTag} = "${copulaText}"`)
    : null;
  // An "is/was" that could not be given a clause of its own must not lose its tense or negation.
  if (!copulaToken && copulaFeatures.length > 0) {
    copulaToken = { ...makeParticle(copulaId, '∅', 'copula', 'copula', 'omitted copula (carries features only)'), zero: true };
  }
  if (copulaToken) copulaToken = withFeatures(copulaToken, copulaFeatures);

  if (copulaText) {
    activeRules.add(`Mood copula (${mood}): "${copulaText}"`);
  } else if (includeCopula && mood === 'declarative') {
    activeRules.add('Declarative copula omitted');
  }
  activeRules.add(`Word order: ${grammar.wordOrder.join(' ')}`);

  const order = grammar.wordOrder.map(part => part.toLowerCase());
  const obliqueSeparate = order.includes('oblique');
  const indirectSeparate = order.includes('indirect');
  const objectGroup = indirectSeparate ? objectOrdered : [...indirectOrdered, ...objectOrdered];
  const constituents = new Map<string, ParsedToken[]>([
    ['verb', vpOrdered],
    ['subject', subjectOrdered],
    ['object', obliqueSeparate ? objectGroup : [...objectGroup, ...ppOrdered]],
    ['indirect', indirectSeparate ? indirectOrdered : []],
    ['oblique', obliqueSeparate ? ppOrdered : []]
  ]);

  const out: ParsedToken[] = [];
  if (copulaToken && grammar.moodCopulas.position === 'clause_initial') {
    out.push(copulaToken);
  }
  for (const key of order) {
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

function pickPronounForm(
  word: string,
  wantedCase: string | null,
  paradigm: PronounForm[]
): PronounForm | null {
  const pf = pronounFeatures(word);
  if (!pf || paradigm.length === 0) return null;
  // Cases to try, most wanted first. What the English word itself says ("myself", "my") comes
  // before its position; a recipient or the object of a preposition falls back to the object form.
  const wanted: string[] = [];
  const want = (value: string | null | undefined) => {
    if (value && !wanted.includes(value)) wanted.push(value);
  };
  if (pf.inherentCase === 'reflexive' || pf.inherentCase === 'possessor') want(pf.inherentCase);
  want(wantedCase === 'indirect' ? null : wantedCase);
  if (wantedCase === 'indirect' || wantedCase === 'oblique' || pf.inherentCase === 'reflexive') want('object');
  want(pf.inherentCase);

  let best: { form: PronounForm; score: number } | null = null;
  for (const form of paradigm) {
    if (form.person !== pf.person || form.number !== pf.number) continue;
    if (form.gender !== 'any' && form.gender !== pf.gender) continue;
    const rank = form.case === 'any' ? wanted.length : wanted.indexOf(form.case);
    if (rank === -1) continue;
    const score = (wanted.length - rank) * 2 + (form.gender !== 'any' ? 1 : 0);
    if (!best || score > best.score) best = { form, score };
  }
  return best?.form ?? null;
}

export function translateSentence(
  input: string,
  options: { mood?: MoodOption } = {},
  store: ConlangStore
): LiveTranslationResult {
  const grammar = resolveGrammarConfig(getGrammarSpec(store));
  const featureMode = grammar.featureAnalysis;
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
      rawWords.push(cleaned.replace(/’/g, "'"));
    }
  }

  // Run compromise NLP tagging across the normalized sentence
  const nlpDoc = nlp(rawWords.join(' '));
  if (featureMode) nlpDoc.compute('root');
  const nlpTermsFlat: NlpTerm[] = [];
  const jsonSentences = nlpDoc.json() as { terms?: { tags?: string[]; root?: string }[] }[];
  for (const s of jsonSentences) {
    for (const term of s.terms ?? []) {
      nlpTermsFlat.push({ tags: new Set(term.tags ?? []), root: term.root ?? null });
    }
  }
  // Tags are only trusted when compromise tokenised the sentence the same way we did.
  const nlpAligned = nlpTermsFlat.length === rawWords.length;

  // Layer 1: Tokenization, Lexicon lookup (manual vs backfilled), POS assignment, and Mood detection
  const nlpTerms = new Map<string, NlpTerm>();
  const layer1Tokens: ParsedToken[] = rawWords.map((raw, idx) => {
    const normalized = raw.toLowerCase();
    const id = `t${idx + 1}`;
    const nlpTags = (nlpAligned || !featureMode ? nlpTermsFlat[idx]?.tags : undefined) ?? new Set<string>();
    nlpTerms.set(id, { tags: nlpTags, root: nlpAligned ? nlpTermsFlat[idx]?.root ?? null : null });
    const hit = findLexiconWithLemma(raw, store);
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

  // Contextual refinement (feature mode): determiners inside a noun phrase
  if (featureMode) {
    for (let i = 0; i < layer1Tokens.length; i++) {
      const tok = layer1Tokens[i];
      const next = layer1Tokens[i + 1];
      const nounAhead = Boolean(next) && (next.pos === 'noun' || next.pos === 'adjective' || next.pos === 'degree' || isNumeralWord(next));
      if (POSSESSIVE_DETERMINERS.has(tok.normalized) && (nounAhead || (tok.normalized !== 'her' && tok.normalized !== 'his'))) {
        tok.pos = 'article';
        tok.npRole = 'possessor';
      } else if (DEMONSTRATIVES.has(tok.normalized)) {
        if (nounAhead) {
          tok.pos = 'article';
          tok.npRole = 'demonstrative';
        } else {
          tok.pos = 'pronoun';
        }
      } else if (isNumeralWord(tok) && nounAhead && !tok.lexiconIsOverride) {
        tok.pos = 'adjective';
        tok.npRole = 'numeral';
      } else if (isNumeralWord(tok) && nounAhead) {
        tok.npRole = 'numeral';
        tok.pos = 'adjective';
      }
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
  let moodIsAuto = true;
  const firstNorm = layer1Tokens[0]?.normalized ?? '';
  if (options.mood && options.mood !== 'auto') {
    mood = options.mood;
    moodReason = `Explicit mood override: ${mood}`;
    moodIsAuto = false;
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
  let copulaFeatures: Feature[] = [];
  let whToken: ParsedToken | null = null;
  let hasWh = false;
  let layer2Input = layer1Tokens;

  if (featureMode) {
    // Feature analysis: English helper words and endings become grammatical features.
    const analysis = analyzeEnglish(layer1Tokens, nlpTerms, { mood, punctuation, grammar });
    if (analysis.imperative && moodIsAuto && mood === 'interrogative' && !punctuation.includes('?')) {
      mood = 'declarative';
      moodReason = 'Imperative clause (no subject before the verb)';
    }
    events.push(...analysis.events);
    layer2Input = analysis.tokens;
    whToken = analysis.wh;
    hasWh = analysis.hasWh;
  } else if (layer1Tokens.length > 0 && layer1Tokens[0].pos === 'auxiliary') {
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

  for (let i = skipIdx; i < layer2Input.length; i++) {
    const tok = layer2Input[i];
    const next = layer2Input[i + 1];

    // Indefinite article omission note
    if (tok.pos === 'article' && ARTICLES_INDEF.has(tok.normalized) && !grammar.articles.indefinite) {
      events.push({
        rule: 'omit_indefinite_article',
        description: `Omitted indefinite article "${tok.raw}" (no indefinite article in Gan grammar)`,
        tokenIds: [tok.id],
        before: tok.raw,
        after: '∅'
      });
      if (!featureMode) continue;
      // In feature mode the article stays until noun-phrase ordering so definiteness can be read from it.
      layer2Tokens.push({ ...tok });
      continue;
    }

    // Infinitival "to + VERB" (e.g. "want to see" → serial verb "want see")
    if (!featureMode && tok.normalized === 'to' && next && (next.pos === 'verb' || COMMON_VERBS.has(next.normalized))) {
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
    if (!featureMode && BE_FORMS.has(tok.normalized) && next && next.normalized.endsWith('ing') && next.normalized.length > 4) {
      const manualStem = findManualVerbStem(next.normalized, store);
      const ingSuffix = getActiveSuffixReplacement('ing', store);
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
    if (BE_FORMS.has(tok.normalized) && !tok.lexiconIsOverride && !tok.englishLemma) {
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
      copulaFeatures = [...copulaFeatures, ...(tok.features ?? [])];
      // Keep its place so the clause it belongs to can be found when the sentence is divided.
      if (featureMode) layer2Tokens.push({ ...tok, pos: 'copula', copulaMarker: true });
      continue;
    }

    // Standalone V-ing matching a manual verb stem + active -ing suffix rule
    if (!featureMode && tok.normalized.endsWith('ing') && tok.normalized.length > 4 && !tok.lexiconIsOverride) {
      const manualStem = findManualVerbStem(tok.normalized, store);
      const ingSuffix = getActiveSuffixReplacement('ing', store);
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

  // Feature mode: decide whether each inflected word is looked up by its dictionary form.
  // An exact lexicon entry for the inflected word always wins and absorbs the inflection.
  const absorbsInflection = new Set<string>();
  if (featureMode) {
    for (const tok of layer2Tokens) {
      if (!tok.englishLemma || tok.englishLemma === tok.normalized) continue;
      const exactManual = tok.lexiconIsOverride && !tok.lemma;
      if (exactManual) {
        absorbsInflection.add(tok.id);
        continue;
      }
      if (tok.lexiconIsOverride && tok.lemma) continue;
      const inflection = (tok.features ?? []).filter(f => f.source === 'inflection');
      const useLemma = grammar.morphology.lemmatizeInflections ||
        tok.npRole === 'possessor' ||
        (tok.features ?? []).some(f => hasRuleFor(f, tok.pos, grammar.morphology));
      if (useLemma) {
        events.push({
          rule: 'dictionary_form',
          description: `"${tok.raw}" is looked up as "${tok.englishLemma}"${inflection.length > 0 ? `; ${inflection.map(f => `${f.category}=${f.value}`).join(', ')} is handled by the morphology rules` : ''}`,
          tokenIds: [tok.id],
          before: tok.raw,
          after: tok.englishLemma
        });
        tok.lookupGloss = tok.englishLemma;
        tok.normalized = tok.englishLemma;
      } else {
        absorbsInflection.add(tok.id);
      }
    }
  }

  // Layer 3: Split coordinate clauses on conjunctions (and/but/or) when both sides contain verbs
  const isPredicateHead = (t: ParsedToken) => t.pos === 'verb' || Boolean(t.copulaMarker);
  const activeRules = new Set<string>();
  const clauses: { tokens: ParsedToken[]; conj?: ParsedToken }[] = [];
  let cur: ParsedToken[] = [];
  for (let i = 0; i < layer2Tokens.length; i++) {
    const tok = layer2Tokens[i];
    if (tok.pos === 'conjunction') {
      const rightHasVerb = layer2Tokens.slice(i + 1).some(isPredicateHead);
      const leftHasVerb = cur.some(isPredicateHead);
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

  // A clause that holds both "is/was" and a verb is really two: "she was not happy | to see me",
  // "I think | the ball is red". Divide it so tense and negation stay with the right one.
  for (let c = 0; c < clauses.length; c++) {
    const toks = clauses[c].tokens;
    const markerAt = toks.findIndex(t => t.copulaMarker);
    if (markerAt === -1) continue;
    let cut = -1;
    const verbAfter = toks.findIndex((t, k) => k > markerAt && t.pos === 'verb');
    if (verbAfter !== -1) {
      cut = verbAfter;
      // "the dog is happy when I see it": the later verb brings its own subject along.
      if (verbAfter - 1 > markerAt + 1 && toks[verbAfter - 1].pos === 'pronoun') {
        cut = verbAfter - 1;
      } else if (toks[verbAfter - 1].pos === 'noun') {
        let start = verbAfter - 1;
        while (start > markerAt + 1 && ['noun', 'adjective', 'degree'].includes(toks[start].pos)) start -= 1;
        if (start > markerAt + 1 && toks[start].pos === 'article') cut = start;
      }
      // The linking word ("when", "because") belongs with the clause it introduces.
      if (cut - 1 > markerAt + 1 && CLAUSE_LINKERS.has(toks[cut - 1].normalized)) cut -= 1;
    } else if (toks.some((t, k) => k < markerAt && t.pos === 'verb')) {
      // Walk back over the subject of "is": a pronoun, or article + adjectives + noun.
      let start = markerAt;
      if (start > 0 && toks[start - 1].pos === 'pronoun') {
        start -= 1;
      } else {
        while (start > 0 && ['noun', 'adjective', 'degree', 'article'].includes(toks[start - 1].pos)) start -= 1;
      }
      if (start < markerAt && toks.slice(0, start).some(t => t.pos === 'verb')) cut = start;
    }
    if (cut <= 0) continue;
    const conj = clauses[c].conj;
    clauses.splice(c, 1, { tokens: toks.slice(0, cut) }, { tokens: toks.slice(cut), conj });
    activeRules.add('Clause divided at "is/was"');
    c -= 1;
  }

  // Question word left in place: put it back where an object or adverb would sit.
  const whPosition = grammar.syntax.whPosition;
  if (whToken && whPosition === 'in_situ') {
    const first = clauses[0].tokens;
    const verbAt = first.findIndex(t => t.pos === 'verb');
    if (verbAt === -1) {
      first.push(whToken);
    } else {
      let k = verbAt + 1;
      while (k < first.length && first[k].pos === 'verb') k += 1;
      if (whToken.pos !== 'adverb') {
        while (k < first.length && first[k].pos === 'adverb') k += 1;
      }
      first.splice(k, 0, whToken);
    }
    activeRules.add('Question word stays in place');
    whToken = null;
  }

  const reordered: ParsedToken[] = [];
  clauses.forEach((clause, idx) => {
    // In feature mode each "is/was" left a marker in its own clause; take it out again here.
    const markers = clause.tokens.filter(t => t.copulaMarker);
    const ordered = reorderSingleClause(clause.tokens.filter(t => !t.copulaMarker), grammar, activeRules, {
      mood,
      includeCopula: idx === 0 && !(hasWh && !grammar.syntax.moodParticleInWhQuestions),
      copulaId: idx === 0 ? 'copula' : `copula-${idx + 1}`,
      isCopular: featureMode ? markers.length > 0 : isCopular,
      copulaFeatures: featureMode ? markers.flatMap(t => t.features ?? []) : []
    });
    if (idx === 0 && whToken) {
      const whTagged = { ...whToken, slot: 'wh' };
      if (whPosition === 'clause_final') {
        ordered.push(whTagged);
        activeRules.add('Question word moves to the end of the clause');
      } else {
        ordered.unshift(whTagged);
        activeRules.add('Question word is fronted');
      }
    }
    reordered.push(...ordered.map(t => ({ ...t, fromClause: idx })));
    if (clause.conj) {
      reordered.push({ ...clause.conj, fromClause: idx });
    }
  });

  // Layer 4: Lexical, Pattern, Grammar & Cypher resolution, then morphology rules and sound rules
  const ruleErrors: string[] = [];
  const unmarked = new Set<string>();
  let affixRuleUnits = 0;

  type Base = Omit<Layer4Token, 'phonemic' | 'morphemes' | 'featureOutcomes' | 'soundSteps'> & { absorbsCase?: boolean };

  const resolveBase = (tok: ParsedToken): Base => {
    const prefix = tok.degreePrefix ?? null;
    const suffix = tok.affixSuffix ?? null;
    const grammarBase = (form: string, displayGloss: string): Base => ({
      tokenId: tok.id,
      gloss: tok.lookupGloss,
      displayGloss,
      role: tok.pos,
      slot: tok.slot ?? tok.pos,
      source: 'grammar',
      isBackfilled: false,
      degreePrefix: null,
      affixSuffix: null,
      baseInput: tok.raw,
      basePhonemic: form,
      scriptFormOverride: null,
      cypherTrace: null
    });

    if (tok.pos === 'copula') {
      return grammarBase(tok.zero ? '' : tok.lookupGloss, mood === 'interrogative' ? '[INT]' : mood === 'subjunctive' ? '[SUBJ]' : '[COP]');
    }
    if (tok.literal !== undefined) {
      return grammarBase(tok.literal, '[LINK]');
    }
    if (tok.pos === 'article' && tok.definiteness && (tok.lookupGloss === grammar.articles.definite || tok.lookupGloss === grammar.articles.indefinite)) {
      return grammarBase(tok.lookupGloss, tok.raw.toLowerCase());
    }
    if (tok.pos === 'article' && !featureMode && (tok.lookupGloss === grammar.articles.definite || tok.lookupGloss === grammar.articles.indefinite)) {
      return grammarBase(tok.lookupGloss, tok.raw.toLowerCase());
    }

    // Pronoun paradigm table
    if (grammar.pronouns.length > 0 && (tok.pos === 'pronoun' || (tok.npRole === 'possessor' && POSSESSIVE_DETERMINERS.has(tok.normalized)))) {
      const form = pickPronounForm(tok.normalized, caseOfSlot(tok.slot), grammar.pronouns);
      if (form) {
        return { ...grammarBase(form.form, tok.normalized), gloss: tok.normalized, absorbsCase: form.case !== 'any' };
      }
    }

    const hit = queryLexicon(tok.lookupGloss, store);
    const isManual = Boolean(hit && hit.entry.isOverride && hit.entry.notes !== 'backfilled');
    if (hit && isManual) {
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
        scriptFormOverride: (prefix || suffix) ? null : hit.entry.scriptForm,
        cypherTrace: null
      };
    }

    const isBackfilled = Boolean(hit && (hit.entry.notes === 'backfilled' || !hit.entry.isOverride));
    const trace = traceCypherForm(tok.normalized, tok.pos, store);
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
      scriptFormOverride: null,
      cypherTrace: trace
    };
  };

  type ClauseOutput = { initial: Layer4Token[]; body: Layer4Token[]; final: Layer4Token[]; tail: Layer4Token[] };
  const clauseOutputs: ClauseOutput[] = clauses.map(() => ({ initial: [], body: [], final: [], tail: [] }));

  for (const tok of reordered) {
    const clauseOut = clauseOutputs[tok.fromClause ?? 0];
    const base = resolveBase(tok);
    const { absorbsCase, ...baseToken } = base;
    const features = tok.features ?? [];
    const absorbed = features.filter(f =>
      (absorbsInflection.has(tok.id) && f.source === 'inflection') ||
      (absorbsCase && f.category === 'case')
    );
    const active = features.filter(f => !absorbed.includes(f));
    const real = realizeWord({
      stem: tok.zero ? null : base.basePhonemic,
      pos: rulePos(tok),
      lemma: tok.englishLemma ?? tok.lookupGloss,
      features: active,
      absorbed,
      extraPrefixes: base.degreePrefix
        ? [{ text: base.degreePrefix, kind: 'prefix', label: tok.degree === 'superlative' ? 'SUPL' : 'CMPR', ruleIndex: null }]
        : [],
      extraSuffixes: base.affixSuffix
        ? [{ text: base.affixSuffix, kind: 'suffix', label: 'pattern', ruleIndex: null }]
        : []
    }, grammar.morphology, grammar.phonology);
    ruleErrors.push(...real.errors);

    for (const outcome of real.outcomes) {
      if (outcome.status === 'unmarked' || outcome.status === 'no_host') {
        unmarked.add(`${outcome.feature.category}=${outcome.feature.value} on ${rulePos(tok)}`);
      }
    }

    const ruleMorphemes = real.morphemes.filter(m => m.ruleIndex !== null);
    affixRuleUnits += ruleMorphemes.length > 0 ? new Set(ruleMorphemes.map(m => m.ruleIndex)).size : 0;
    const prefixLabels = ruleMorphemes.filter(m => m.kind === 'prefix').map(m => m.label);
    const suffixLabels = ruleMorphemes.filter(m => m.kind === 'suffix').map(m => m.label);
    const displayGloss = [...prefixLabels, base.displayGloss, ...suffixLabels].join('-');
    const changed = real.word !== base.basePhonemic;

    const particleToken = (form: string, label: string, where: string): Layer4Token => {
      const joined = applyWordRulesSafe(form);
      return {
        tokenId: tok.id,
        gloss: label,
        displayGloss: label,
        role: 'particle',
        slot: `${base.slot}.${where}`,
        source: 'grammar',
        isBackfilled: false,
        degreePrefix: null,
        affixSuffix: null,
        baseInput: label,
        basePhonemic: form,
        phonemic: joined,
        scriptFormOverride: null,
        cypherTrace: null
      };
    };
    const byPlacement = (placement: string) => real.particles.filter(p => p.placement === placement && p.form.length > 0);
    // Slot 1 sits next to the word; higher slots sit further out.
    const before = byPlacement('before').sort((a, b) => b.slot - a.slot).map(p => particleToken(p.form, p.label, 'particle'));
    const after = byPlacement('after').sort((a, b) => a.slot - b.slot).map(p => particleToken(p.form, p.label, 'particle'));
    clauseOut.initial.push(...byPlacement('clause_initial').sort((a, b) => a.slot - b.slot).map(p => particleToken(p.form, p.label, 'clause-particle')));
    clauseOut.final.push(...byPlacement('clause_final').sort((a, b) => a.slot - b.slot).map(p => particleToken(p.form, p.label, 'clause-particle')));

    const target = tok.slot === 'conj' ? clauseOut.tail : clauseOut.body;
    target.push(...before);
    if (!tok.zero && real.word.length > 0) {
      target.push({
        ...baseToken,
        displayGloss,
        phonemic: real.word,
        scriptFormOverride: changed ? null : base.scriptFormOverride,
        morphemes: real.morphemes,
        featureOutcomes: real.outcomes,
        soundSteps: real.soundSteps
      });
    } else if (tok.zero && real.outcomes.length > 0 && before.length + after.length === 0) {
      // Nothing visible was produced; outcomes are still reported through `unmarkedFeatures`.
    }
    target.push(...after);
  }

  function applyWordRulesSafe(form: string): string {
    const real = realizeWord({ stem: form, pos: 'particle', lemma: form, features: [] }, grammar.morphology, grammar.phonology);
    return real.word;
  }

  const layer4Tokens: Layer4Token[] = clauseOutputs.flatMap(c => [...c.initial, ...c.body, ...c.final, ...c.tail]);

  // Provenance / accuracy metrics
  let manualUnits = 0;
  let grammarUnits = affixRuleUnits;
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
    const enc = traceEncode(tok.phonemic, store);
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

  // Phrase-level sound rules run across word boundaries once every word is built.
  const phrase = applyPhraseRules(layer4Tokens.map(t => t.phonemic), grammar.phonology);
  ruleErrors.push(...phrase.errors);
  const phraseChanged = phrase.steps.length > 0;

  const joinedPhonemic = phrase.output + punctuation;
  const surface = joinedPhonemic.length > 0
    ? joinedPhonemic.charAt(0).toUpperCase() + joinedPhonemic.slice(1)
    : '';
  const interlinearGloss = layer4Tokens.map(t => t.displayGloss).join(' ');

  const wholeScriptTrace = traceEncode(joinedPhonemic, store);
  const noOverrides = layer5Tokens.every(t => t.scriptFormOverride === null) || phraseChanged;
  const allScript = noOverrides
    ? wholeScriptTrace.script
    : layer5Tokens.map(t => t.script).join(' ') + punctuation;
  const orthoWarnings = noOverrides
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
    ipa: grammar.phonology.inventory.length > 0 ? toIpa(phrase.output, grammar.phonology) : null,
    script: allScript,
    interlinearGloss,
    orthoWarnings,
    ruleErrors: [...new Set(ruleErrors)],
    unmarkedFeatures: [...unmarked],
    phraseSteps: phrase.steps,
    metrics,
    layer1: {
      tokens: layer1Tokens,
      mood,
      moodReason,
      punctuation
    },
    layer2: {
      events,
      tokens: layer2Tokens.filter(t => !t.copulaMarker)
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
