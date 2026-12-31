import nlp from 'compromise';
import type { ResolvedGrammarConfig } from '../core/grammar.js';
import { hasRuleFor, type Feature } from '../core/morphology.js';
import type { MorphEvent, ParsedToken, SentenceMood } from './translator.js';

/**
 * English-side analysis: turns English inflection and helper words into
 * grammatical features, so the target-language rules decide how (or whether)
 * each one is expressed.
 */

export type NlpTerm = { tags: Set<string>; root: string | null };

export type EnglishAnalysis = {
  tokens: ParsedToken[];
  events: MorphEvent[];
  /** A question word pulled out of the clause for placement by the wh-position setting. */
  wh: ParsedToken | null;
  hasWh: boolean;
  imperative: boolean;
};

export const BE_WORDS = new Set(['am', 'is', 'are', 'was', 'were', 'be', 'been', 'being']);
const HAVE_WORDS = new Set(['have', 'has', 'had']);
const DO_WORDS = new Set(['do', 'does', 'did']);
const FUTURE_WORDS = new Set(['will', 'shall']);
const PAST_AUX = new Set(['was', 'were', 'had', 'did']);
const WH_OBJECT = new Set(['what', 'who', 'whom', 'which']);
const WH_ADVERB = new Set(['where', 'when', 'why', 'how']);
export const DEMONSTRATIVES = new Set(['this', 'that', 'these', 'those']);
export const POSSESSIVE_DETERMINERS = new Set(['my', 'your', 'his', 'her', 'its', 'our', 'their']);
const NUMBER_WORDS = new Set([
  'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty', 'thirty',
  'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety', 'hundred', 'thousand', 'million'
]);

const IRREGULAR_VERBS: Record<string, string> = {
  saw: 'see', seen: 'see', went: 'go', gone: 'go', ate: 'eat', eaten: 'eat', gave: 'give', given: 'give',
  took: 'take', taken: 'take', knew: 'know', known: 'know', made: 'make', said: 'say', came: 'come',
  got: 'get', gotten: 'get', found: 'find', thought: 'think', told: 'tell', felt: 'feel', left: 'leave',
  kept: 'keep', held: 'hold', heard: 'hear', wrote: 'write', written: 'write', bought: 'buy', sold: 'sell',
  built: 'build', slept: 'sleep', ran: 'run', drank: 'drink', drunk: 'drink', spoke: 'speak', spoken: 'speak',
  had: 'have', has: 'have', did: 'do', does: 'do', done: 'do', was: 'be', were: 'be', been: 'be', is: 'be',
  am: 'be', are: 'be', broke: 'break', broken: 'break', brought: 'bring', began: 'begin', begun: 'begin',
  fell: 'fall', fallen: 'fall', flew: 'fly', flown: 'fly', grew: 'grow', grown: 'grow', lost: 'lose',
  met: 'meet', paid: 'pay', sang: 'sing', sung: 'sing', sat: 'sit', stood: 'stand', swam: 'swim',
  taught: 'teach', threw: 'throw', thrown: 'throw', understood: 'understand', won: 'win', wore: 'wear',
  worn: 'wear', sent: 'send', spent: 'spend', led: 'lead', meant: 'mean', became: 'become', chose: 'choose',
  chosen: 'choose', drew: 'draw', drawn: 'draw', drove: 'drive', driven: 'drive', forgot: 'forget',
  forgotten: 'forget', hid: 'hide', hidden: 'hide', rode: 'ride', ridden: 'ride', rose: 'rise', risen: 'rise',
  shook: 'shake', shaken: 'shake', stole: 'steal', stolen: 'steal', woke: 'wake', woken: 'wake', died: 'die'
};
const IRREGULAR_NOUNS: Record<string, string> = {
  men: 'man', women: 'woman', children: 'child', people: 'person', mice: 'mouse', teeth: 'tooth',
  feet: 'foot', geese: 'goose', oxen: 'ox', lives: 'life', wives: 'wife', knives: 'knife',
  leaves: 'leaf', wolves: 'wolf', eyes: 'eye'
};

function clean(word: string): string | null {
  const w = word.trim().toLowerCase();
  return /^[a-z]+$/.test(w) ? w : null;
}

export function verbLemma(word: string, term: NlpTerm | undefined): string {
  const lower = word.toLowerCase();
  if (IRREGULAR_VERBS[lower]) return IRREGULAR_VERBS[lower];
  const root = term?.root ? clean(term.root) : null;
  if (root && root !== lower) return root;
  const inf = clean(nlp(lower).verbs().toInfinitive().text());
  if (inf) return inf;
  if (lower.length > 4 && lower.endsWith('ing')) {
    const stem = lower.slice(0, -3);
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) return stem.slice(0, -1);
    return stem;
  }
  if (lower.length > 3 && lower.endsWith('ied')) return `${lower.slice(0, -3)}y`;
  if (lower.length > 3 && lower.endsWith('ed')) return lower.slice(0, -2);
  if (lower.length > 3 && lower.endsWith('es')) return lower.slice(0, -2);
  if (lower.length > 2 && lower.endsWith('s') && !lower.endsWith('ss')) return lower.slice(0, -1);
  return lower;
}

export function nounLemma(word: string, term: NlpTerm | undefined): string {
  const lower = word.toLowerCase();
  if (IRREGULAR_NOUNS[lower]) return IRREGULAR_NOUNS[lower];
  const root = term?.root ? clean(term.root) : null;
  if (root && root !== lower) return root;
  const sing = clean(nlp(lower).nouns().toSingular().text());
  if (sing) return sing;
  if (lower.length > 3 && lower.endsWith('ies')) return `${lower.slice(0, -3)}y`;
  if (lower.length > 3 && /(?:s|x|z|ch|sh)es$/.test(lower)) return lower.slice(0, -2);
  if (lower.length > 2 && lower.endsWith('s') && !lower.endsWith('ss')) return lower.slice(0, -1);
  return lower;
}

function isPluralNoun(tok: ParsedToken, term: NlpTerm | undefined): boolean {
  if (IRREGULAR_NOUNS[tok.normalized]) return true;
  if (term?.tags.has('Plural')) return true;
  if (term?.tags.has('Singular') || term?.tags.has('Uncountable')) return false;
  return false;
}

export function isNumeralWord(tok: ParsedToken): boolean {
  return /^\d+([.,]\d+)?$/.test(tok.normalized) || NUMBER_WORDS.has(tok.normalized) || tok.lexiconPos === 'number' || tok.lexiconPos === 'numeral';
}

type Ctx = {
  mood: SentenceMood;
  punctuation: string;
  grammar: ResolvedGrammarConfig;
};

export function analyzeEnglish(layer1: ParsedToken[], terms: Map<string, NlpTerm>, ctx: Ctx): EnglishAnalysis {
  const morph = ctx.grammar.morphology;
  const events: MorphEvent[] = [];
  let toks: ParsedToken[] = layer1.map(t => ({ ...t }));
  const term = (t: ParsedToken | undefined) => (t ? terms.get(t.id) : undefined);
  const tags = (t: ParsedToken | undefined) => term(t)?.tags ?? new Set<string>();

  const isAuxWord = (t: ParsedToken | undefined) =>
    Boolean(t) && (BE_WORDS.has(t!.normalized) || HAVE_WORDS.has(t!.normalized) || DO_WORDS.has(t!.normalized) || FUTURE_WORDS.has(t!.normalized));
  const isVerbish = (t: ParsedToken | undefined) => {
    if (!t) return false;
    if (isAuxWord(t)) return false;
    if (t.pos === 'verb') return true;
    if (t.lexiconIsOverride) return false;
    if (t.pos === 'adjective' || t.pos === 'article' || t.pos === 'pronoun' || t.pos === 'preposition' || t.pos === 'conjunction' || t.pos === 'adverb') return false;
    return tags(t).has('Verb') && !tags(t).has('Modal');
  };
  const isIng = (t: ParsedToken | undefined) => Boolean(t && t.normalized.length > 4 && t.normalized.endsWith('ing'));
  const isParticiple = (t: ParsedToken | undefined) => {
    if (!t || t.pos === 'adjective') return false;
    const tg = tags(t);
    return tg.has('Participle') || tg.has('PastTense') || tg.has('Passive') || Boolean(IRREGULAR_VERBS[t.normalized]) || /(?:ed|en)$/.test(t.normalized);
  };
  const startsNounPhrase = (t: ParsedToken | undefined) =>
    Boolean(t) && (t!.pos === 'pronoun' || t!.pos === 'article' || t!.pos === 'noun' || t!.pos === 'adjective' || t!.pos === 'degree');
  const negationRule = hasRuleFor({ category: 'polarity', value: 'negative' }, 'verb', morph) ||
    hasRuleFor({ category: 'polarity', value: 'negative' }, 'copula', morph);
  const optional = (category: string, value: string, pos: string, source: Feature['source']): Feature[] =>
    hasRuleFor({ category, value }, pos, morph) ? [{ category, value, source }] : [];

  const addFeatures = (t: ParsedToken, features: Feature[]) => {
    const existing = t.features ?? [];
    const merged = [...existing];
    for (const f of features) {
      if (!merged.some(e => e.category === f.category && e.value === f.value)) merged.push(f);
    }
    t.features = merged;
  };

  // --- Question words -------------------------------------------------------
  let wh: ParsedToken | null = null;
  let hasWh = false;
  let start = 0;
  const first = toks[0];
  if (first && (WH_OBJECT.has(first.normalized) || WH_ADVERB.has(first.normalized))) {
    hasWh = true;
    first.npRole = 'wh';
    first.pos = WH_ADVERB.has(first.normalized) ? 'adverb' : 'pronoun';
    start = 1;
  }

  // --- Fronted auxiliary of a question: "Do you want…", "What is he killing?" --
  const pendingAux: ParsedToken[] = [];
  let pendingNeg = false;
  {
    const aux = toks[start];
    if (aux && isAuxWord(aux)) {
      let k = start + 1;
      let neg = false;
      if (toks[k]?.normalized === 'not') { neg = true; k += 1; }
      const rest = toks.slice(k);
      const subjectFollows = startsNounPhrase(toks[k]) && !isVerbish(toks[k]);
      let mainLater = false;
      if (BE_WORDS.has(aux.normalized)) {
        mainLater = rest.some(t => (isIng(t) && (t.pos === 'verb' || tags(t).has('Gerund'))) || (t.pos === 'verb' && isParticiple(t)));
      } else if (HAVE_WORDS.has(aux.normalized)) {
        mainLater = rest.some(t => isVerbish(t) && isParticiple(t)) || rest.some(t => t.normalized === 'been');
      } else {
        mainLater = rest.some(t => isVerbish(t) || BE_WORDS.has(t.normalized) || HAVE_WORDS.has(t.normalized));
      }
      if (subjectFollows && mainLater) {
        pendingAux.push(aux);
        const removed = [aux.id];
        if (neg && negationRule) {
          pendingNeg = true;
          removed.push(toks[start + 1].id);
        }
        const isDo = DO_WORDS.has(aux.normalized);
        events.push({
          rule: isDo ? 'strip_question_aux' : 'strip_fronted_aux',
          description: `Stripped fronted English auxiliary "${aux.raw}"; its tense and aspect move onto the main verb`,
          tokenIds: removed,
          before: aux.raw,
          after: '∅'
        });
        toks = toks.filter(t => !removed.includes(t.id));
        // A fronted question word that is not the subject is an object or adverbial.
        if (hasWh) {
          wh = toks[0];
          toks = toks.slice(1);
        }
      }
    }
  }
  // Copular wh-question: "What is this?" – the question word is the predicate.
  if (hasWh && !wh && toks[1] && BE_WORDS.has(toks[1].normalized) && toks.length > 2 && !toks.slice(2).some(isVerbish)) {
    wh = toks[0];
    toks = [...toks.slice(2), toks[1]];
  }

  // --- Leading subjunctive cue ---------------------------------------------
  if (ctx.mood === 'subjunctive' && toks[0]?.normalized === 'may') {
    const cop = ctx.grammar.moodCopulas.subjunctive ?? '(omitted)';
    events.push({
      rule: 'strip_subjunctive_aux',
      description: `Stripped subjunctive cue "${toks[0].raw}" → subjunctive copula "${cop}"`,
      tokenIds: [toks[0].id],
      before: toks[0].raw,
      after: `[SUBJ: ${cop}]`
    });
    toks = toks.slice(1);
  }

  // --- Verb groups ----------------------------------------------------------
  const out: ParsedToken[] = [];
  let finiteSeen = false;
  let imperative = false;
  let usedPending = false;

  const chainFeatures = (chain: ParsedToken[], main: ParsedToken): Feature[] => {
    const features: Feature[] = [];
    const head = chain[0];
    if (head) {
      if (FUTURE_WORDS.has(head.normalized)) features.push({ category: 'tense', value: 'future', source: 'auxiliary' });
      else if (PAST_AUX.has(head.normalized)) features.push({ category: 'tense', value: 'past', source: 'auxiliary' });
      else features.push(...optional('tense', 'present', 'verb', 'auxiliary'));
    }
    for (let c = 0; c < chain.length; c++) {
      const aux = chain[c];
      const following = chain[c + 1] ?? main;
      // These are carried jointly by the helper word and the main verb's own ending, so an exact
      // lexicon entry for the inflected verb ("thinking", "given") absorbs them.
      if (HAVE_WORDS.has(aux.normalized)) {
        features.push({ category: 'aspect', value: 'perfect', source: 'inflection' });
      } else if (BE_WORDS.has(aux.normalized)) {
        if (isIng(following)) features.push({ category: 'aspect', value: 'progressive', source: 'inflection' });
        else if (following === main) features.push({ category: 'voice', value: 'passive', source: 'inflection' });
      }
    }
    return features;
  };

  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    const prevOut = out[out.length - 1];

    if (t.pos === 'conjunction') {
      finiteSeen = false;
      out.push(t);
      continue;
    }

    // Auxiliary chain followed by a main verb.
    if (isAuxWord(t) || (!usedPending && pendingAux.length > 0 && isVerbish(t))) {
      const chain: ParsedToken[] = usedPending ? [] : [...pendingAux];
      const adverbs: ParsedToken[] = [];
      const removedNots: ParsedToken[] = [];
      let neg = usedPending ? false : pendingNeg;
      let j = i;
      while (j < toks.length) {
        const u = toks[j];
        if (u.normalized === 'not') { removedNots.push(u); j += 1; continue; }
        if (u.pos === 'adverb' && j > i) { adverbs.push(u); j += 1; continue; }
        if (isAuxWord(u)) {
          const later = toks.slice(j + 1).find(x => x.normalized !== 'not' && x.pos !== 'adverb');
          if (later && (isVerbish(later) || isAuxWord(later))) { chain.push(u); j += 1; continue; }
        }
        break;
      }
      const main = toks[j];
      const lastAux = chain[chain.length - 1];
      let compatible = Boolean(main && lastAux && isVerbish(main));
      if (compatible && BE_WORDS.has(lastAux.normalized)) compatible = isIng(main) || isParticiple(main);
      if (compatible && HAVE_WORDS.has(lastAux.normalized)) compatible = isParticiple(main);

      if (compatible) {
        usedPending = true;
        neg = neg || (removedNots.length > 0 && negationRule);
        const features = chainFeatures(chain, main);
        if (neg) features.push({ category: 'polarity', value: 'negative', source: 'auxiliary' });
        const lemma = verbLemma(main.normalized, term(main));
        const stripped = chain.filter(c => toks.includes(c));
        if (stripped.length > 0 || removedNots.length > 0) {
          const words = [...stripped, ...(negationRule ? removedNots : [])].map(x => x.raw);
          if (words.length > 0) {
            events.push({
              rule: 'verb_group',
              description: `Read "${[...words, main.raw].join(' ')}" as ${lemma} + ${features.map(f => `${f.category}=${f.value}`).join(', ') || 'no marked features'}`,
              tokenIds: [...stripped.map(x => x.id), main.id],
              before: [...words, main.raw].join(' '),
              after: `${lemma}${features.map(f => `.${f.value}`).join('')}`
            });
          }
        }
        // Imperative "Do not go" / "Don't go": no subject before the auxiliary.
        if (!finiteSeen && out.length === 0 && DO_WORDS.has(lastAux.normalized) && !ctx.punctuation.includes('?') && pendingAux.length === 0) {
          imperative = true;
        }
        if (!negationRule) out.push(...removedNots);
        out.push(...adverbs);
        const mainTok: ParsedToken = { ...main, pos: 'verb', englishLemma: lemma };
        addFeatures(mainTok, features);
        out.push(mainTok);
        finiteSeen = true;
        i = j;
        continue;
      }

      if (isAuxWord(t)) {
        if (BE_WORDS.has(t.normalized)) {
          // Copular "be": keep the token so the clause is read as copular; attach its features.
          const features: Feature[] = [];
          if (PAST_AUX.has(t.normalized)) features.push({ category: 'tense', value: 'past', source: 'auxiliary' });
          else features.push(...optional('tense', 'present', 'copula', 'auxiliary'));
          const copTok: ParsedToken = { ...t };
          if (toks[i + 1]?.normalized === 'not' && negationRule) {
            features.push({ category: 'polarity', value: 'negative', source: 'auxiliary' });
            i += 1;
          }
          addFeatures(copTok, features);
          out.push(copTok);
          finiteSeen = true;
          continue;
        }
        if (HAVE_WORDS.has(t.normalized) || DO_WORDS.has(t.normalized)) {
          // "have" / "do" as the main verb.
          const lemma = HAVE_WORDS.has(t.normalized) ? 'have' : 'do';
          const mainTok: ParsedToken = { ...t, pos: 'verb', englishLemma: lemma };
          addFeatures(mainTok, PAST_AUX.has(t.normalized)
            ? [{ category: 'tense', value: 'past', source: 'inflection' }]
            : optional('tense', 'present', 'verb', 'inflection'));
          out.push(mainTok);
          finiteSeen = true;
          continue;
        }
        out.push(t);
        continue;
      }
    }

    // Infinitive "to + verb".
    if (t.normalized === 'to' && toks[i + 1] && (isVerbish(toks[i + 1]) || tags(toks[i + 1]).has('Infinitive'))) {
      const next = toks[i + 1];
      events.push({
        rule: 'infinitive_marker',
        description: `Stripped infinitive marker "to" before verb "${next.raw}"`,
        tokenIds: [t.id, next.id],
        before: `to ${next.raw}`,
        after: next.raw
      });
      const verbTok: ParsedToken = { ...next, pos: 'verb', englishLemma: verbLemma(next.normalized, term(next)) };
      addFeatures(verbTok, [{ category: 'form', value: 'infinitive', source: 'auxiliary' }]);
      out.push(verbTok);
      i += 1;
      continue;
    }

    // Simple verbs.
    if (t.pos === 'verb') {
      const tg = tags(t);
      const lemma = verbLemma(t.normalized, term(t));
      const verbTok: ParsedToken = { ...t, englishLemma: lemma };
      if (isIng(t) && lemma !== t.normalized) {
        addFeatures(verbTok, [{ category: 'form', value: 'gerund', source: 'inflection' }]);
      } else if (!finiteSeen) {
        const isPast = tg.has('PastTense') || (Boolean(IRREGULAR_VERBS[t.normalized]) && lemma !== t.normalized && !/s$/.test(t.normalized));
        const noSubject = out.every(o => o.pos === 'adverb');
        if (isPast) {
          addFeatures(verbTok, [{ category: 'tense', value: 'past', source: 'inflection' }]);
        } else if (noSubject && !hasWh && ctx.mood !== 'interrogative' && lemma === t.normalized) {
          imperative = true;
        } else {
          addFeatures(verbTok, optional('tense', 'present', 'verb', 'inflection'));
        }
        finiteSeen = true;
      } else if (prevOut && prevOut.pos !== 'verb' && tags(t).has('PastTense')) {
        addFeatures(verbTok, [{ category: 'tense', value: 'past', source: 'inflection' }]);
      }
      out.push(verbTok);
      continue;
    }

    // Adjectival past participle ("the broken cup") – only when a rule wants it.
    if (t.pos === 'adjective' && !t.lexiconIsOverride && hasRuleFor({ category: 'form', value: 'past_participle' }, 'adjective', morph)) {
      const tg = tags(t);
      const lemma = verbLemma(t.normalized, term(t));
      if (lemma !== t.normalized && (tg.has('Participle') || tg.has('PastTense') || IRREGULAR_VERBS[t.normalized] || /ed$/.test(t.normalized))) {
        const adjTok: ParsedToken = { ...t, englishLemma: lemma };
        addFeatures(adjTok, [{ category: 'form', value: 'past_participle', source: 'inflection' }]);
        out.push(adjTok);
        continue;
      }
    }

    // Nouns: possessive 's and plural.
    if (t.pos === 'noun') {
      const nounTok: ParsedToken = { ...t };
      let base = t.normalized;
      const possessive = /(?:'s|s')$/.test(base) || tags(t).has('Possessive');
      if (/(?:'s|s')$/.test(base)) {
        base = base.endsWith("s'") ? base.slice(0, -1) : base.slice(0, -2);
      }
      if (possessive) {
        nounTok.npRole = 'possessor';
        events.push({
          rule: 'possessive',
          description: `Read "${t.raw}" as possessor "${base}"`,
          tokenIds: [t.id],
          before: t.raw,
          after: `${base}.POSS`
        });
      }
      const plural = base !== t.normalized ? /s'$/.test(t.normalized) : isPluralNoun(t, term(t));
      const lemma = plural ? nounLemma(base, base === t.normalized ? term(t) : undefined) : base;
      if (lemma !== t.normalized) nounTok.englishLemma = lemma;
      if (plural) addFeatures(nounTok, [{ category: 'number', value: 'plural', source: 'inflection' }]);
      else addFeatures(nounTok, optional('number', 'singular', 'noun', 'inflection'));
      out.push(nounTok);
      continue;
    }

    out.push(t);
  }

  // A lone word is a citation form, not a command.
  if (layer1.length < 2) imperative = false;

  // Mark imperative on the first verb.
  if (imperative) {
    const verb = out.find(o => o.pos === 'verb');
    if (verb) addFeatures(verb, [{ category: 'mood', value: 'imperative', source: 'syntax' }]);
  }

  return { tokens: out, events, wh, hasWh, imperative };
}

/** Person / number / gender of an English pronoun, for the pronoun paradigm table. */
export function pronounFeatures(word: string): { person: '1' | '2' | '3'; number: 'sg' | 'pl'; gender: 'm' | 'f' | 'n' | 'any'; inherentCase: 'subject' | 'object' | 'possessor' | 'reflexive' | null } | null {
  const table: Record<string, [string, string, string, string | null]> = {
    i: ['1', 'sg', 'any', 'subject'], me: ['1', 'sg', 'any', 'object'], my: ['1', 'sg', 'any', 'possessor'], mine: ['1', 'sg', 'any', 'possessor'], myself: ['1', 'sg', 'any', 'reflexive'],
    you: ['2', 'sg', 'any', null], your: ['2', 'sg', 'any', 'possessor'], yours: ['2', 'sg', 'any', 'possessor'], yourself: ['2', 'sg', 'any', 'reflexive'], yourselves: ['2', 'pl', 'any', 'reflexive'],
    he: ['3', 'sg', 'm', 'subject'], him: ['3', 'sg', 'm', 'object'], his: ['3', 'sg', 'm', 'possessor'], himself: ['3', 'sg', 'm', 'reflexive'],
    she: ['3', 'sg', 'f', 'subject'], her: ['3', 'sg', 'f', 'object'], hers: ['3', 'sg', 'f', 'possessor'], herself: ['3', 'sg', 'f', 'reflexive'],
    it: ['3', 'sg', 'n', null], its: ['3', 'sg', 'n', 'possessor'], itself: ['3', 'sg', 'n', 'reflexive'],
    we: ['1', 'pl', 'any', 'subject'], us: ['1', 'pl', 'any', 'object'], our: ['1', 'pl', 'any', 'possessor'], ours: ['1', 'pl', 'any', 'possessor'], ourselves: ['1', 'pl', 'any', 'reflexive'],
    they: ['3', 'pl', 'any', 'subject'], them: ['3', 'pl', 'any', 'object'], their: ['3', 'pl', 'any', 'possessor'], theirs: ['3', 'pl', 'any', 'possessor'], themselves: ['3', 'pl', 'any', 'reflexive']
  };
  const row = table[word.toLowerCase()];
  if (!row) return null;
  return {
    person: row[0] as '1' | '2' | '3',
    number: row[1] as 'sg' | 'pl',
    gender: row[2] as 'm' | 'f' | 'n' | 'any',
    inherentCase: row[3] as 'subject' | 'object' | 'possessor' | 'reflexive' | null
  };
}
