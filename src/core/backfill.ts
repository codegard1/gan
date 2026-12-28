import type { DatabaseSync } from 'node:sqlite';
import nlp from 'compromise';
import { words } from 'popular-english-words';
import { getDatabase } from '../db/client.js';
import { generateForm } from './cypher.js';

export type BackfillEntry = {
  gloss: string;
  phonemic: string;
  pos: string;
  isOverride: false;
  source: 'cypher';
  notes: 'backfilled';
};

const EXCLUDED_TOKENS = new Set([
  'http', 'https', 'www', 'html', 'htm', 'php', 'asp', 'aspx', 'jsp', 'xml', 'json',
  'css', 'pdf', 'jpg', 'jpeg', 'png', 'gif', 'svg', 'bmp', 'txt', 'doc', 'docx',
  'xls', 'zip', 'tar', 'mp', 'com', 'org', 'net', 'edu', 'gov', 'co', 'uk', 'us',
  'de', 'fr', 'ca', 'au', 'jp', 'cn', 'ru', 'en', 'es', 'it', 'nl', 'se', 'no',
  'fi', 'pl', 'pt', 'br', 'tr', 'id', 'th', 'kr', 'ch', 'at', 'be', 'dk', 'ie',
  'il', 'in', 'mx', 'nz', 'za', 'ar', 'cl', 'co', 'cz', 'gr', 'hu', 'ro', 'sk',
  'ua', 'vn', 'nbsp', 'amp', 'quot', 'gt', 'lt', 'utf', 'iso', 'charset', 'src',
  'href', 'img', 'div', 'span', 'td', 'tr', 'tbody', 'thead', 'ul', 'li', 'br',
  'hr', 'faq', 'rss', 'cdn', 'api', 'sdk', 'cli', 'url', 'uri', 'dns', 'ssl',
  'tls', 'sql', 'inc', 'llc', 'ltd', 'corp', 'est', 'jan', 'feb', 'mar', 'apr',
  'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'mon', 'tue', 'wed',
  'thu', 'fri', 'sat', 'sun', 'pm', 'am', 'vs', 'etc', 'eg', 'ie', 'st', 'nd',
  'rd', 'th', 'mr', 'mrs', 'ms', 'dr', 'jr', 'sr', 'prof', 're', 'fwd', 'cc',
  'bcc', 'isbn', 'issn', 'doi', 'pmid', 'vol', 'pp', 'ed', 'al', 'cf', 'op',
  'xx', 'xxx', 'xxxx', 'aa', 'bb', 'dd', 'ee', 'ff', 'gg', 'hh', 'ii', 'jj',
  'kk', 'll', 'mm', 'nn', 'oo', 'qq', 'rr', 'ss', 'tt', 'uu', 'vv', 'ww', 'yy',
  'zz', 'th', 'ing', 'tion', 'ment', 'ness', 'pre', 'pro', 'sub', 'non', 'un',
  'var', 'let', 'def', 'fn', 'str', 'int', 'bool', 'null', 'nil', 'eof', 'err',
  'misc', 'qty', 'sku', 'upc', 'ean', 'faq', 'tos', 'eula', 'dmca', 'gdpr',
  'gps', 'usb', 'cpu', 'gpu', 'ram', 'rom', 'ssd', 'hdd', 'lcd', 'led', 'dvd',
  'cd', 'tv', 'pc', 'os', 'ui', 'ux', 'qa', 'hr', 'pr', 'ip', 'id', 'ok', 'hi',
  'yo', 'oh', 'ah', 'eh', 'um', 'uh', 'er', 'hm', 'hmm', 'ha', 'ho', 'he',
  'ya', 'ye', 'na', 'la', 'lo', 'da', 'de', 'di', 'do', 'el', 'en', 'et', 'ex'
]);

const CURATED_POS: Record<string, string> = {
  // Pronouns
  i: 'pronoun', me: 'pronoun', my: 'pronoun', mine: 'pronoun', myself: 'pronoun',
  you: 'pronoun', your: 'pronoun', yours: 'pronoun', yourself: 'pronoun', yourselves: 'pronoun',
  he: 'pronoun', him: 'pronoun', his: 'pronoun', himself: 'pronoun',
  she: 'pronoun', her: 'pronoun', hers: 'pronoun', herself: 'pronoun',
  it: 'pronoun', its: 'pronoun', itself: 'pronoun',
  we: 'pronoun', us: 'pronoun', our: 'pronoun', ours: 'pronoun', ourselves: 'pronoun',
  they: 'pronoun', them: 'pronoun', their: 'pronoun', theirs: 'pronoun', themselves: 'pronoun',
  who: 'pronoun', whom: 'pronoun', whose: 'pronoun', which: 'pronoun', what: 'pronoun',
  this: 'determiner', that: 'determiner', these: 'determiner', those: 'determiner',
  someone: 'pronoun', anyone: 'pronoun', everyone: 'pronoun', nobody: 'pronoun',
  somebody: 'pronoun', anybody: 'pronoun', everybody: 'pronoun',
  something: 'pronoun', anything: 'pronoun', everything: 'pronoun', nothing: 'pronoun',
  // Determiners / Articles
  the: 'article', an: 'article',
  some: 'determiner', any: 'determiner', all: 'determiner', every: 'determiner',
  each: 'determiner', both: 'determiner', many: 'determiner', much: 'determiner',
  few: 'determiner', several: 'determiner', such: 'determiner', no: 'determiner',
  another: 'determiner', other: 'determiner', own: 'determiner',
  // Conjunctions
  and: 'conjunction', or: 'conjunction', but: 'conjunction', nor: 'conjunction',
  yet: 'conjunction', so: 'conjunction', because: 'conjunction', although: 'conjunction',
  though: 'conjunction', while: 'conjunction', unless: 'conjunction', whether: 'conjunction',
  if: 'conjunction', since: 'conjunction', until: 'conjunction', whereas: 'conjunction',
  // Prepositions
  of: 'preposition', in: 'preposition', to: 'preposition', for: 'preposition',
  with: 'preposition', on: 'preposition', at: 'preposition', from: 'preposition',
  by: 'preposition', about: 'preposition', as: 'preposition', into: 'preposition',
  like: 'preposition', through: 'preposition', after: 'preposition', over: 'preposition',
  between: 'preposition', out: 'preposition', against: 'preposition', during: 'preposition',
  without: 'preposition', before: 'preposition', under: 'preposition', around: 'preposition',
  among: 'preposition', across: 'preposition', behind: 'preposition', beyond: 'preposition',
  near: 'preposition', off: 'preposition', toward: 'preposition', towards: 'preposition',
  upon: 'preposition', within: 'preposition', along: 'preposition', despite: 'preposition',
  inside: 'preposition', outside: 'preposition', throughout: 'preposition', above: 'preposition',
  below: 'preposition', beside: 'preposition', besides: 'preposition', except: 'preposition',
  // Core verbs & auxiliaries
  be: 'verb', am: 'verb', is: 'verb', are: 'verb', was: 'verb', were: 'verb', been: 'verb', being: 'verb',
  have: 'verb', has: 'verb', had: 'verb', having: 'verb',
  do: 'verb', does: 'verb', did: 'verb', done: 'verb', doing: 'verb',
  will: 'verb', would: 'verb', shall: 'verb', should: 'verb', can: 'verb', could: 'verb',
  may: 'verb', might: 'verb', must: 'verb',
  want: 'verb', see: 'verb', help: 'verb', go: 'verb', get: 'verb', make: 'verb',
  know: 'verb', think: 'verb', take: 'verb', come: 'verb', give: 'verb', find: 'verb',
  tell: 'verb', ask: 'verb', work: 'verb', seem: 'verb', feel: 'verb', try: 'verb',
  leave: 'verb', call: 'verb', keep: 'verb', let: 'verb', begin: 'verb', show: 'verb',
  hear: 'verb', play: 'verb', run: 'verb', move: 'verb', live: 'verb', believe: 'verb',
  hold: 'verb', bring: 'verb', happen: 'verb', write: 'verb', provide: 'verb', sit: 'verb',
  stand: 'verb', lose: 'verb', pay: 'verb', meet: 'verb', include: 'verb', continue: 'verb',
  set: 'verb', learn: 'verb', change: 'verb', lead: 'verb', understand: 'verb', watch: 'verb',
  follow: 'verb', stop: 'verb', create: 'verb', speak: 'verb', read: 'verb', allow: 'verb',
  add: 'verb', spend: 'verb', grow: 'verb', open: 'verb', walk: 'verb', win: 'verb',
  offer: 'verb', remember: 'verb', love: 'verb', consider: 'verb', appear: 'verb', buy: 'verb',
  wait: 'verb', serve: 'verb', die: 'verb', send: 'verb', expect: 'verb', build: 'verb',
  stay: 'verb', fall: 'verb', cut: 'verb', reach: 'verb', kill: 'verb', remain: 'verb',
  eat: 'verb', drink: 'verb', sleep: 'verb', say: 'verb', said: 'verb', went: 'verb',
  // Core adverbs
  not: 'adverb', also: 'adverb', very: 'adverb', often: 'adverb', however: 'adverb',
  too: 'adverb', usually: 'adverb', really: 'adverb', already: 'adverb', always: 'adverb',
  never: 'adverb', sometimes: 'adverb', together: 'adverb', likely: 'adverb', simply: 'adverb',
  generally: 'adverb', instead: 'adverb', actually: 'adverb', again: 'adverb', rather: 'adverb',
  almost: 'adverb', especially: 'adverb', ever: 'adverb', quickly: 'adverb', slowly: 'adverb',
  well: 'adverb', now: 'adverb', then: 'adverb', here: 'adverb', there: 'adverb',
  just: 'adverb', only: 'adverb', even: 'adverb', still: 'adverb', more: 'adverb',
  most: 'adverb', less: 'adverb', least: 'adverb', quite: 'adverb', perhaps: 'adverb',
  maybe: 'adverb', soon: 'adverb', today: 'adverb', tomorrow: 'adverb', yesterday: 'adverb',
  // Core adjectives
  good: 'adjective', new: 'adjective', first: 'adjective', last: 'adjective', long: 'adjective',
  great: 'adjective', little: 'adjective', old: 'adjective', right: 'adjective', big: 'adjective',
  high: 'adjective', different: 'adjective', small: 'adjective', large: 'adjective', next: 'adjective',
  early: 'adjective', young: 'adjective', important: 'adjective', public: 'adjective', bad: 'adjective',
  same: 'adjective', able: 'adjective', red: 'adjective', blue: 'adjective', green: 'adjective',
  yellow: 'adjective', black: 'adjective', white: 'adjective', cold: 'adjective', hot: 'adjective',
  warm: 'adjective', cool: 'adjective', special: 'adjective', dark: 'adjective', bright: 'adjective',
  happy: 'adjective', sad: 'adjective', fast: 'adjective', slow: 'adjective', tall: 'adjective',
  short: 'adjective', hard: 'adjective', soft: 'adjective', strong: 'adjective', weak: 'adjective',
  // Numbers
  zero: 'number', one: 'number', two: 'number', three: 'number', four: 'number',
  five: 'number', six: 'number', seven: 'number', eight: 'number', nine: 'number',
  ten: 'number', eleven: 'number', twelve: 'number', twenty: 'number', thirty: 'number',
  forty: 'number', fifty: 'number', hundred: 'number', thousand: 'number', million: 'number',
  // Interjections
  yes: 'interjection', hello: 'interjection', please: 'interjection', thanks: 'interjection',
  sorry: 'interjection', goodbye: 'interjection', welcome: 'interjection'
};

export function classifyEnglishPos(word: string): string {
  const lower = word.toLowerCase();
  if (CURATED_POS[lower]) return CURATED_POS[lower];

  const doc = nlp(lower);
  const terms = doc.json() as { terms?: { tags?: string[] }[] }[];
  const tags = new Set(terms[0]?.terms?.[0]?.tags ?? []);

  if (tags.has('Pronoun')) return 'pronoun';
  if (tags.has('Preposition')) return 'preposition';
  if (tags.has('Conjunction')) return 'conjunction';
  if (tags.has('Determiner')) return 'determiner';
  if (tags.has('Value') || tags.has('Cardinal') || tags.has('Ordinal')) return 'number';
  if (tags.has('Expression')) return 'interjection';
  if (tags.has('Adverb')) return 'adverb';
  if (tags.has('Adjective') || tags.has('Comparative') || tags.has('Superlative')) return 'adjective';
  if (tags.has('Verb') || tags.has('Infinitive') || tags.has('PresentTense') || tags.has('PastTense') || tags.has('Gerund') || tags.has('Participle')) return 'verb';
  if (tags.has('Noun')) return 'noun';

  if (lower.length > 4 && lower.endsWith('ly')) return 'adverb';
  if (/(?:ous|ful|ive|ible|able|less|ish|ary|ory)$/.test(lower)) return 'adjective';
  return 'noun';
}

export function generateBackfillEntries(options: {
  targetCount?: number;
  existingGlosses?: Set<string>;
  db?: DatabaseSync;
} = {}): BackfillEntry[] {
  const targetCount = options.targetCount ?? 3000;
  const db = options.db ?? getDatabase();
  const existing = new Set<string>(
    [...(options.existingGlosses ?? [])].map(g => g.toLowerCase())
  );

  // Use a large pool so after filtering artifacts & existing words we comfortably reach targetCount
  const rawList: string[] = words.getMostPopular(Math.max(targetCount * 2 + 1000, 7000));
  const seen = new Set<string>();
  const results: BackfillEntry[] = [];

  for (const raw of rawList) {
    if (results.length >= targetCount) break;
    const gloss = raw.trim().toLowerCase();
    if (!/^[a-z]{2,24}$/.test(gloss)) continue;
    if (EXCLUDED_TOKENS.has(gloss)) continue;
    if (existing.has(gloss) || seen.has(gloss)) continue;

    seen.add(gloss);
    const pos = classifyEnglishPos(gloss);
    results.push({
      gloss,
      phonemic: generateForm(gloss, pos, db),
      pos,
      isOverride: false,
      source: 'cypher',
      notes: 'backfilled'
    });
  }

  return results;
}

export function backfillLexicon(options: {
  targetCount?: number;
  db?: DatabaseSync;
} = {}): { inserted: number; skippedExisting: number; totalLexicon: number } {
  const db = options.db ?? getDatabase();
  const targetCount = options.targetCount ?? 3000;

  const existingRows = db.prepare('SELECT gloss FROM lexicon').all() as { gloss: string }[];
  const existingGlosses = new Set(existingRows.map(r => r.gloss.toLowerCase()));
  const entries = generateBackfillEntries({ targetCount, existingGlosses, db });

  let inserted = 0;
  db.exec('BEGIN');
  try {
    const stmt = db.prepare(`INSERT INTO lexicon (gloss, phonemic, script_form, pos, is_override, source, notes)
      VALUES (?, ?, NULL, ?, 0, 'cypher', 'backfilled')`);
    for (const entry of entries) {
      stmt.run(entry.gloss, entry.phonemic, entry.pos);
      inserted += 1;
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  const totalLexicon = Number(
    (db.prepare('SELECT COUNT(*) AS count FROM lexicon').get() as { count: number }).count
  );
  return {
    inserted,
    skippedExisting: existingRows.length,
    totalLexicon
  };
}
