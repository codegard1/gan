import type { z } from 'zod';
import type { ConlangStore, StoredOrthoRule } from './store.js';
import { OrthoRuleSchema, type OrthoRule } from './types.js';

export type OrthoRuleInput = z.input<typeof OrthoRuleSchema>;
export type { StoredOrthoRule } from './store.js';

export type LexiconConsistencyReport = {
  checkedCount: number;
  roundTripIssues: { id: number; gloss: string; phonemic: string; script: string; decoded: string[] }[];
  collisions: { script: string; phonemes: string[] }[];
};

export type GlyphSegment = {
  text: string;
  glyphUrl: string | null;
  phonemicSeq: string | null;
};

export function listOrthoRules(store: ConlangStore): StoredOrthoRule[] {
  return [...store.orthoRules]
    .sort((a, b) => a.priority - b.priority || a.id - b.id)
    .map(rule => ({ ...rule }));
}

export function createOrthoRule(input: OrthoRuleInput, store: ConlangStore): number {
  const rule = OrthoRuleSchema.parse(input);
  const id = store.allocateId('orthoRules');
  store.orthoRules.push({
    id,
    phonemicSeq: rule.phonemicSeq,
    scriptSeq: rule.scriptSeq,
    contextLeft: rule.contextLeft ?? null,
    contextRight: rule.contextRight ?? null,
    priority: rule.priority,
    direction: rule.direction,
    glyphUrl: rule.glyphUrl ?? null
  });
  return id;
}

export function updateOrthoRule(id: number, input: OrthoRuleInput, store: ConlangStore): boolean {
  const rule = OrthoRuleSchema.parse(input);
  const existing = store.orthoRules.find(item => item.id === id);
  if (!existing) return false;
  existing.phonemicSeq = rule.phonemicSeq;
  existing.scriptSeq = rule.scriptSeq;
  existing.contextLeft = rule.contextLeft ?? null;
  existing.contextRight = rule.contextRight ?? null;
  existing.priority = rule.priority;
  existing.direction = rule.direction;
  existing.glyphUrl = rule.glyphUrl ?? null;
  return true;
}

export function deleteOrthoRule(id: number, store: ConlangStore): boolean {
  const idx = store.orthoRules.findIndex(item => item.id === id);
  if (idx === -1) return false;
  store.orthoRules.splice(idx, 1);
  return true;
}

function rulesFor(direction: 'encode' | 'decode', store: ConlangStore): OrthoRule[] {
  return [...store.orthoRules]
    .filter(rule => (rule.direction === direction || rule.direction === 'both') && rule.phonemicSeq.length > 0 && rule.scriptSeq.length > 0)
    .sort((a, b) => a.priority - b.priority || a.id - b.id);
}

export function encodeFast(phonemic: string, rules: OrthoRule[]): string {
  const encodeRules = rules.filter(r => (r.direction === 'encode' || r.direction === 'both') && r.phonemicSeq.length > 0 && r.scriptSeq.length > 0);
  if (encodeRules.length === 0) return phonemic;
  let script = '';
  for (let i = 0; i < phonemic.length;) {
    const matches = encodeRules.filter(rule => phonemic.startsWith(rule.phonemicSeq, i) &&
      inContext(rule, phonemic.slice(0, i), phonemic.slice(i + rule.phonemicSeq.length)));
    if (matches.length > 0) {
      matches.sort((a, b) => a.priority - b.priority || b.phonemicSeq.length - a.phonemicSeq.length);
      const rule = matches[0];
      script += rule.scriptSeq;
      i += rule.phonemicSeq.length;
    } else {
      const char = String.fromCodePoint(phonemic.codePointAt(i)!);
      script += char;
      i += char.length;
    }
  }
  return script;
}

export function segmentScriptGlyphs(script: string, rules: OrthoRule[]): GlyphSegment[] {
  const glyphRules = rules
    .filter(r => r.scriptSeq.length > 0 && Boolean(r.glyphUrl))
    .sort((a, b) => b.scriptSeq.length - a.scriptSeq.length || a.priority - b.priority);
  if (glyphRules.length === 0 || script.length === 0) {
    return script ? [{ text: script, glyphUrl: null, phonemicSeq: null }] : [];
  }
  const segments: GlyphSegment[] = [];
  let plain = '';
  for (let i = 0; i < script.length;) {
    const matched = glyphRules.find(r => script.startsWith(r.scriptSeq, i));
    if (matched) {
      if (plain) {
        segments.push({ text: plain, glyphUrl: null, phonemicSeq: null });
        plain = '';
      }
      segments.push({ text: matched.scriptSeq, glyphUrl: matched.glyphUrl ?? null, phonemicSeq: matched.phonemicSeq });
      i += matched.scriptSeq.length;
    } else {
      const char = String.fromCodePoint(script.codePointAt(i)!);
      plain += char;
      i += char.length;
    }
  }
  if (plain) segments.push({ text: plain, glyphUrl: null, phonemicSeq: null });
  return segments;
}

function inContext(rule: OrthoRule, left: string, right: string): boolean {
  return (!rule.contextLeft || new RegExp(`(?:${rule.contextLeft})$`, 'u').test(left)) &&
    (!rule.contextRight || new RegExp(`^(?:${rule.contextRight})`, 'u').test(right));
}

export type OrthoEncodeSpan = {
  phonemicStart: number;
  phonemicEnd: number;
  phonemicText: string;
  scriptStart: number;
  scriptEnd: number;
  scriptText: string;
  rule: OrthoRule | null;
};

export function traceEncode(phonemic: string, store: ConlangStore): { script: string; warnings: string[]; spans: OrthoEncodeSpan[] } {
  const rules = rulesFor('encode', store);
  let script = '';
  const spans: OrthoEncodeSpan[] = [];
  for (let i = 0; i < phonemic.length;) {
    const matches = rules.filter(rule => phonemic.startsWith(rule.phonemicSeq, i) &&
      inContext(rule, phonemic.slice(0, i), phonemic.slice(i + rule.phonemicSeq.length)));
    matches.sort((a, b) => a.priority - b.priority || b.phonemicSeq.length - a.phonemicSeq.length);
    const rule = matches[0];
    if (rule) {
      const scriptStart = script.length;
      script += rule.scriptSeq;
      spans.push({
        phonemicStart: i,
        phonemicEnd: i + rule.phonemicSeq.length,
        phonemicText: rule.phonemicSeq,
        scriptStart,
        scriptEnd: script.length,
        scriptText: rule.scriptSeq,
        rule
      });
      i += rule.phonemicSeq.length;
    } else {
      const char = String.fromCodePoint(phonemic.codePointAt(i)!);
      const scriptStart = script.length;
      script += char;
      spans.push({
        phonemicStart: i,
        phonemicEnd: i + char.length,
        phonemicText: char,
        scriptStart,
        scriptEnd: script.length,
        scriptText: char,
        rule: null
      });
      i += char.length;
    }
  }
  const decoded = decode(script, store);
  const warnings = decoded.ambiguous ? ['Ambiguous script: multiple phonemic candidates.'] : [];
  if (!decoded.candidates.includes(phonemic)) warnings.push('The encoded form does not decode to the original phonemic text.');
  return { script, warnings, spans };
}

export function encode(phonemic: string, store: ConlangStore): { script: string; warnings: string[] } {
  const { script, warnings } = traceEncode(phonemic, store);
  return { script, warnings };
}

type Piece = { text: string; start: number; end: number; rule?: OrthoRule };
export function decode(script: string, store: ConlangStore): { candidates: string[]; ambiguous: boolean } {
  const rules = rulesFor('decode', store);
  const paths: Piece[][] = [];
  function visit(index: number, pieces: Piece[]): void {
    if (index === script.length) {
      paths.push(pieces);
      return;
    }
    const matches = rules.filter(rule => script.startsWith(rule.scriptSeq, index));
    if (matches.length) {
      for (const rule of matches) {
        const end = index + rule.scriptSeq.length;
        visit(end, [...pieces, { text: rule.phonemicSeq, start: index, end, rule }]);
      }
    }
    if (!matches.length || matches.every(rule => rule.contextLeft || rule.contextRight)) {
      const char = String.fromCodePoint(script.codePointAt(index)!);
      visit(index + char.length, [...pieces, { text: char, start: index, end: index + char.length }]);
    }
  }
  visit(0, []);
  const validPaths = paths.filter(pieces => pieces.every((piece, index) => {
    const left = pieces.slice(0, index).map(p => p.text).join('');
    if (piece.rule) {
      return inContext(piece.rule, left, pieces.slice(index + 1).map(p => p.text).join(''));
    }
    return !rules.some(rule => {
      if (!script.startsWith(rule.scriptSeq, piece.start)) return false;
      const end = piece.start + rule.scriptSeq.length;
      const last = pieces.findIndex((part, i) => i >= index && part.end === end);
      return last !== -1 && inContext(rule, left, pieces.slice(last + 1).map(p => p.text).join(''));
    });
  }));
  const candidates = [...new Set(validPaths.map(pieces => pieces.map(p => p.text).join('')))];
  return { candidates, ambiguous: candidates.length > 1 };
}

export function checkRoundTrip(phonemic: string, store: ConlangStore): { ok: boolean; script: string; decoded: string[] } {
  const { script } = encode(phonemic, store);
  const { candidates } = decode(script, store);
  return { ok: candidates.length === 1 && candidates[0] === phonemic, script, decoded: candidates };
}

export function checkLexiconConsistency(store: ConlangStore): LexiconConsistencyReport {
  const rows = [...store.lexicon].sort((a, b) => a.id - b.id);
  const roundTripIssues: LexiconConsistencyReport['roundTripIssues'] = [];
  const forms = new Map<string, Set<string>>();
  for (const row of rows) {
    const result = checkRoundTrip(row.phonemic, store);
    const script = row.scriptForm ?? result.script;
    const decoded = row.scriptForm === null ? result.decoded : decode(script, store).candidates;
    if (decoded.length !== 1 || decoded[0] !== row.phonemic) {
      roundTripIssues.push({ id: row.id, gloss: row.gloss, phonemic: row.phonemic, script, decoded });
    }
    const phonemes = forms.get(script) ?? new Set<string>();
    phonemes.add(row.phonemic);
    forms.set(script, phonemes);
  }
  const collisions: LexiconConsistencyReport['collisions'] = [];
  for (const [script, phonemes] of forms) {
    if (phonemes.size > 1) collisions.push({ script, phonemes: [...phonemes] });
  }
  return { checkedCount: rows.length, roundTripIssues, collisions };
}
