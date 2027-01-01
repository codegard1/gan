import { PhonologySchema, type Phoneme, type PhonologySpec, type SoundRule } from './types.js';

/**
 * Phonology engine.
 *
 * Pattern language (used by sound rules, phonotactic constraints, morphology
 * conditions and orthography contexts): a JavaScript regular expression with
 * three additions:
 *   {Name}  a phoneme class. {C} and {V} are built from the inventory; other
 *           names come from the user-defined class list.
 *   +       a morpheme boundary (literal, never a quantifier). Use * or {1,}
 *           where a "one or more" quantifier is needed.
 *   #       a word edge.
 */

export type ResolvedPhonology = {
  spec: PhonologySpec;
  /** Inventory sorted longest symbol first, for greedy segmentation. */
  inventory: Phoneme[];
  bySymbol: Map<string, Phoneme>;
  classes: Map<string, string[]>;
  /** Concrete syllable templates, each a list of class names. */
  shapes: string[][];
};

export type Segment = { text: string; phoneme: Phoneme | null };

export type PhonologyIssue = {
  kind: 'unknown_segment' | 'syllable_shape' | 'forbidden_sequence' | 'invalid_pattern';
  message: string;
};

export type SoundRuleStep = {
  rule: SoundRule;
  ruleIndex: number;
  before: string;
  after: string;
};

export const EMPTY_PHONOLOGY: PhonologySpec = PhonologySchema.parse({});

const resolvedCache = new WeakMap<PhonologySpec, ResolvedPhonology>();

export function resolvePhonology(spec: PhonologySpec | undefined | null): ResolvedPhonology {
  const source = spec ?? EMPTY_PHONOLOGY;
  const cached = resolvedCache.get(source);
  if (cached) return cached;

  // A row that is still being typed has no symbol yet. An empty symbol would match
  // everywhere without consuming anything, so it must never reach the matcher.
  const phonemes = source.phonemes.filter(p => p.symbol.length > 0);
  const inventory = [...phonemes].sort((a, b) => b.symbol.length - a.symbol.length);
  const bySymbol = new Map<string, Phoneme>();
  for (const p of phonemes) {
    if (!bySymbol.has(p.symbol)) bySymbol.set(p.symbol, p);
  }
  const classes = new Map<string, string[]>();
  classes.set('C', phonemes.filter(p => p.kind === 'consonant').map(p => p.symbol));
  classes.set('V', phonemes.filter(p => p.kind === 'vowel').map(p => p.symbol));
  for (const cls of source.classes) {
    if (cls.name) classes.set(cls.name, cls.members.filter(m => m.length > 0));
  }
  const shapes = source.syllableShapes.flatMap(shape => expandShape(shape));
  const resolved: ResolvedPhonology = { spec: source, inventory, bySymbol, classes, shapes };
  resolvedCache.set(source, resolved);
  return resolved;
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Translate the pattern language into JavaScript regex source. */
export function compilePattern(pattern: string, ph: ResolvedPhonology): string {
  let out = '';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '\\' && i + 1 < pattern.length) {
      out += ch + pattern[i + 1];
      i += 1;
      continue;
    }
    if (ch === '+') {
      out += '\\+';
      continue;
    }
    if (ch === '{') {
      const close = pattern.indexOf('}', i);
      const name = close === -1 ? '' : pattern.slice(i + 1, close);
      if (/^[A-Z][A-Za-z0-9]*$/.test(name)) {
        const members = ph.classes.get(name);
        if (!members) throw new Error(`Unknown phoneme class {${name}}`);
        if (members.length === 0) {
          out += '(?!)';
        } else {
          const sorted = [...members].sort((a, b) => b.length - a.length).map(escapeRegex);
          out += `(?:${sorted.join('|')})`;
        }
        i = close;
        continue;
      }
    }
    out += ch;
  }
  return out;
}

export function testPattern(pattern: string, text: string, ph: ResolvedPhonology): boolean {
  return new RegExp(compilePattern(pattern, ph), 'u').test(text);
}

export function validatePattern(pattern: string | null | undefined, ph: ResolvedPhonology): string | null {
  if (!pattern) return null;
  try {
    new RegExp(compilePattern(pattern, ph), 'u');
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}

/** Expand a syllable template such as "(C)V(C)" or "C{Glide}V" into concrete class sequences. */
export function expandShape(shape: string): string[][] {
  type Unit = { name: string; optional: boolean };
  const units: Unit[] = [];
  let optional = false;
  for (let i = 0; i < shape.length; i++) {
    const ch = shape[i];
    if (ch === '(') { optional = true; continue; }
    if (ch === ')') { optional = false; continue; }
    if (ch === '{') {
      const close = shape.indexOf('}', i);
      if (close === -1) break;
      units.push({ name: shape.slice(i + 1, close), optional });
      i = close;
      continue;
    }
    if (/\s/.test(ch)) continue;
    units.push({ name: ch, optional });
  }
  let results: string[][] = [[]];
  for (const unit of units) {
    const withUnit = results.map(r => [...r, unit.name]);
    results = unit.optional ? [...results, ...withUnit] : withUnit;
  }
  const seen = new Set<string>();
  return results.filter(r => {
    if (r.length === 0) return false;
    const key = r.join(' ');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Greedy longest-match segmentation of one word into phonemes. */
export function segmentWord(word: string, ph: ResolvedPhonology): Segment[] {
  const segments: Segment[] = [];
  for (let i = 0; i < word.length;) {
    const match = ph.inventory.find(p => p.symbol.length > 0 && word.startsWith(p.symbol, i));
    if (match) {
      segments.push({ text: match.symbol, phoneme: match });
      i += match.symbol.length;
    } else {
      const char = String.fromCodePoint(word.codePointAt(i)!);
      segments.push({ text: char, phoneme: null });
      i += char.length;
    }
  }
  return segments;
}

function inClass(segment: Segment, className: string, ph: ResolvedPhonology): boolean {
  const members = ph.classes.get(className);
  return Boolean(members && members.includes(segment.text));
}

/**
 * Split segments into syllables using the allowed shapes. Prefers parses with
 * the fewest onsetless syllables (maximal onset). Returns null when no parse exists.
 */
export function syllabify(segments: Segment[], ph: ResolvedPhonology): Segment[][] | null {
  if (ph.shapes.length === 0 || segments.length === 0) return null;
  const vowels = ph.classes.get('V') ?? [];
  type Best = { cost: number; parse: Segment[][] } | null;
  const memo = new Map<number, Best>();

  const solve = (index: number): Best => {
    if (index === segments.length) return { cost: 0, parse: [] };
    if (memo.has(index)) return memo.get(index)!;
    let best: Best = null;
    for (const shape of ph.shapes) {
      const end = index + shape.length;
      if (end > segments.length) continue;
      let ok = true;
      for (let k = 0; k < shape.length; k++) {
        if (!inClass(segments[index + k], shape[k], ph)) { ok = false; break; }
      }
      if (!ok) continue;
      const rest = solve(end);
      if (!rest) continue;
      const onsetless = vowels.includes(segments[index].text) && index > 0 ? 1 : 0;
      const cost = rest.cost + onsetless;
      if (!best || cost < best.cost) {
        best = { cost, parse: [segments.slice(index, end), ...rest.parse] };
      }
    }
    memo.set(index, best);
    return best;
  };

  return solve(0)?.parse ?? null;
}

const WORD_SPLIT = /([\s\-]+)/u;

function splitWords(text: string): { text: string; isWord: boolean }[] {
  return text.split(WORD_SPLIT).filter(part => part.length > 0).map(part => ({
    text: part,
    isWord: !/^[\s\-]+$/u.test(part)
  }));
}

function stripEdgePunctuation(word: string): { lead: string; core: string; trail: string } {
  const match = /^([?!.,;:"()]*)(.*?)([?!.,;:"()]*)$/su.exec(word);
  return { lead: match?.[1] ?? '', core: match?.[2] ?? word, trail: match?.[3] ?? '' };
}

/** Check one phonemic string (possibly several words) against inventory, syllable shapes and constraints. */
export function checkPhonotactics(text: string, ph: ResolvedPhonology): PhonologyIssue[] {
  const issues: PhonologyIssue[] = [];
  if (ph.inventory.length === 0) return issues;
  for (const part of splitWords(text)) {
    if (!part.isWord) continue;
    const { core } = stripEdgePunctuation(part.text);
    if (!core) continue;
    const segments = segmentWord(core, ph);
    const unknown = [...new Set(segments.filter(s => !s.phoneme).map(s => s.text))];
    if (unknown.length > 0) {
      issues.push({
        kind: 'unknown_segment',
        message: `"${core}" contains ${unknown.map(u => `"${u}"`).join(', ')}, not in the phoneme inventory`
      });
    } else if (ph.shapes.length > 0 && !syllabify(segments, ph)) {
      issues.push({
        kind: 'syllable_shape',
        message: `"${core}" cannot be divided into the allowed syllable shapes`
      });
    }
    for (const constraint of ph.spec.forbidden) {
      if (!constraint.pattern.trim()) continue;
      try {
        if (new RegExp(compilePattern(constraint.pattern, ph), 'u').test(`#${core}#`)) {
          issues.push({
            kind: 'forbidden_sequence',
            message: `"${core}" matches forbidden pattern ${constraint.pattern}${constraint.message ? ` (${constraint.message})` : ''}`
          });
        }
      } catch (error) {
        issues.push({ kind: 'invalid_pattern', message: `Constraint ${constraint.pattern}: ${(error as Error).message}` });
      }
    }
  }
  return issues;
}

function stressedIndex(count: number, stress: PhonologySpec['stress']): number {
  if (stress === 'initial') return 0;
  if (stress === 'final') return count - 1;
  if (stress === 'penultimate') return Math.max(0, count - 2);
  return -1;
}

/** IPA transcription of a phonemic string. Segments without an IPA value pass through unchanged. */
export function toIpa(text: string, ph: ResolvedPhonology): string {
  if (ph.inventory.length === 0) return text;
  return splitWords(text).map(part => {
    if (!part.isWord) return part.text;
    const { lead, core, trail } = stripEdgePunctuation(part.text);
    const segments = segmentWord(core, ph);
    const render = (segs: Segment[]) => segs.map(s => s.phoneme?.ipa || s.text).join('');
    const syllables = ph.spec.stress !== 'none' ? syllabify(segments, ph) : null;
    if (syllables && syllables.length > 1) {
      const idx = stressedIndex(syllables.length, ph.spec.stress);
      return lead + syllables.map((syl, i) => (i === idx ? 'ˈ' : i > 0 ? '.' : '') + render(syl)).join('') + trail;
    }
    return lead + render(segments) + trail;
  }).join('');
}

function ruleRegex(rule: SoundRule, ph: ResolvedPhonology): RegExp {
  const target = rule.target ? `(?:${compilePattern(rule.target, ph)})` : '';
  const left = rule.left ? `(?<=${compilePattern(rule.left, ph)})` : '';
  const right = rule.right ? `(?=${compilePattern(rule.right, ph)})` : '';
  if (!target && !left && !right) throw new Error('A rule needs a target or a context');
  return new RegExp(`${left}${target}${right}`, 'gu');
}

/** A row that has been added but not filled in yet. */
function isBlankRule(rule: SoundRule): boolean {
  return !rule.target && !rule.left && !rule.right;
}

function mentionsBoundary(rule: SoundRule): boolean {
  const hasBoundary = (text: string | null | undefined) => {
    if (!text) return false;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '\\') { i += 1; continue; }
      if (text[i] === '+') return true;
    }
    return false;
  };
  return hasBoundary(rule.target) || hasBoundary(rule.left) || hasBoundary(rule.right);
}

function runRules(
  input: string,
  rules: { rule: SoundRule; ruleIndex: number }[],
  ph: ResolvedPhonology,
  steps: SoundRuleStep[],
  errors: string[],
  display: (text: string) => string
): string {
  let current = input;
  for (const { rule, ruleIndex } of rules) {
    let next: string;
    try {
      next = current.replace(ruleRegex(rule, ph), rule.replacement);
    } catch (error) {
      errors.push(`Sound rule ${rule.name || `#${ruleIndex + 1}`}: ${(error as Error).message}`);
      continue;
    }
    if (next !== current) {
      steps.push({ rule, ruleIndex, before: display(current), after: display(next) });
      current = next;
    }
  }
  return current;
}

/**
 * Join the morphemes of one word and apply word-scope sound rules.
 * Rules that mention the morpheme boundary "+" run first, in list order, while
 * the boundaries are still visible. All other rules then run on the joined word.
 */
export function applyWordRules(
  morphemes: string[],
  ph: ResolvedPhonology
): { output: string; steps: SoundRuleStep[]; errors: string[] } {
  const parts = morphemes.filter(m => m.length > 0);
  const steps: SoundRuleStep[] = [];
  const errors: string[] = [];
  const rules = ph.spec.rules
    .map((rule, ruleIndex) => ({ rule, ruleIndex }))
    .filter(r => r.rule.enabled && r.rule.scope === 'word' && !isBlankRule(r.rule));
  if (rules.length === 0) return { output: parts.join(''), steps, errors };

  const strip = (text: string) => text.replace(/^#|#$/g, '');
  let current = `#${parts.join('+')}#`;
  current = runRules(current, rules.filter(r => mentionsBoundary(r.rule)), ph, steps, errors, strip);
  current = current.replace(/\+/g, '');
  current = runRules(current, rules.filter(r => !mentionsBoundary(r.rule)), ph, steps, errors, strip);
  return { output: current.replace(/[#+]/g, ''), steps, errors };
}

/** Apply phrase-scope rules across word boundaries. "#" matches any word edge; deleting it joins words. */
export function applyPhraseRules(
  words: string[],
  ph: ResolvedPhonology
): { output: string; steps: SoundRuleStep[]; errors: string[] } {
  const steps: SoundRuleStep[] = [];
  const errors: string[] = [];
  const plain = words.join(' ');
  const rules = ph.spec.rules
    .map((rule, ruleIndex) => ({ rule, ruleIndex }))
    .filter(r => r.rule.enabled && r.rule.scope === 'phrase' && !isBlankRule(r.rule));
  if (rules.length === 0 || words.length === 0) return { output: plain, steps, errors };
  const toPlain = (text: string) => text.replace(/^#|#$/g, '').replace(/#/g, ' ');
  const result = runRules(`#${words.join('#')}#`, rules, ph, steps, errors, toPlain);
  return { output: toPlain(result), steps, errors };
}

export type InventoryCoverage = {
  /** Characters used in lexicon forms that no phoneme accounts for, with an example word each. */
  unknownSegments: { segment: string; count: number; example: string }[];
  /** Phonemes never used by any checked lexicon form. */
  unusedPhonemes: string[];
};

export function analyseInventoryCoverage(forms: string[], ph: ResolvedPhonology): InventoryCoverage {
  const unknown = new Map<string, { count: number; example: string }>();
  const used = new Set<string>();
  for (const form of forms) {
    for (const part of splitWords(form)) {
      if (!part.isWord) continue;
      for (const seg of segmentWord(stripEdgePunctuation(part.text).core, ph)) {
        if (seg.phoneme) {
          used.add(seg.phoneme.symbol);
        } else {
          const entry = unknown.get(seg.text) ?? { count: 0, example: form };
          entry.count += 1;
          unknown.set(seg.text, entry);
        }
      }
    }
  }
  return {
    unknownSegments: [...unknown.entries()]
      .map(([segment, v]) => ({ segment, count: v.count, example: v.example }))
      .sort((a, b) => b.count - a.count),
    unusedPhonemes: ph.spec.phonemes.map(p => p.symbol).filter(sym => sym.length > 0 && !used.has(sym))
  };
}
