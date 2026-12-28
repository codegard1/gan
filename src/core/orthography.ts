import type { DatabaseSync } from 'node:sqlite';
import { getDatabase } from '../db/client.js';
import { OrthoRuleSchema, type OrthoRule } from './types.js';
import type { z } from 'zod';

export type OrthoRuleInput = z.input<typeof OrthoRuleSchema>;
export type StoredOrthoRule = OrthoRule & { id: number };

export type LexiconConsistencyReport = {
  checkedCount: number;
  roundTripIssues: { id: number; gloss: string; phonemic: string; script: string; decoded: string[] }[];
  collisions: { script: string; phonemes: string[] }[];
};

type Row = { id?: number; phonemic_seq: string; script_seq: string; context_left: string | null; context_right: string | null; priority: number; direction: 'encode' | 'decode' | 'both' };

export function listOrthoRules(db: DatabaseSync = getDatabase()): StoredOrthoRule[] {
  const rows = db.prepare('SELECT id, phonemic_seq, script_seq, context_left, context_right, priority, direction FROM ortho_rules ORDER BY priority, id').all() as (Row & { id: number })[];
  return rows.map(row => ({
    id: row.id,
    phonemicSeq: row.phonemic_seq,
    scriptSeq: row.script_seq,
    contextLeft: row.context_left,
    contextRight: row.context_right,
    priority: row.priority,
    direction: row.direction
  }));
}

export function createOrthoRule(input: OrthoRuleInput, db: DatabaseSync = getDatabase()): number {
  const rule = OrthoRuleSchema.parse(input);
  const result = db.prepare(`INSERT INTO ortho_rules (phonemic_seq, script_seq, context_left, context_right, priority, direction)
    VALUES (?, ?, ?, ?, ?, ?)`)
    .run(rule.phonemicSeq, rule.scriptSeq, rule.contextLeft ?? null, rule.contextRight ?? null, rule.priority, rule.direction);
  return Number(result.lastInsertRowid);
}

export function updateOrthoRule(id: number, input: OrthoRuleInput, db: DatabaseSync = getDatabase()): boolean {
  const rule = OrthoRuleSchema.parse(input);
  const result = db.prepare(`UPDATE ortho_rules
    SET phonemic_seq = ?, script_seq = ?, context_left = ?, context_right = ?, priority = ?, direction = ?
    WHERE id = ?`)
    .run(rule.phonemicSeq, rule.scriptSeq, rule.contextLeft ?? null, rule.contextRight ?? null, rule.priority, rule.direction, id);
  return Number(result.changes) > 0;
}

export function deleteOrthoRule(id: number, db: DatabaseSync = getDatabase()): boolean {
  const result = db.prepare('DELETE FROM ortho_rules WHERE id = ?').run(id);
  return Number(result.changes) > 0;
}

function rulesFor(direction: 'encode' | 'decode', db: DatabaseSync): OrthoRule[] {
  const rows = db.prepare("SELECT * FROM ortho_rules WHERE direction IN (?, 'both') ORDER BY priority, id").all(direction) as Row[];
  return rows.map(row => ({
    phonemicSeq: row.phonemic_seq, scriptSeq: row.script_seq,
    contextLeft: row.context_left, contextRight: row.context_right,
    priority: row.priority, direction: row.direction
  })).filter(rule => rule.phonemicSeq.length > 0 && rule.scriptSeq.length > 0);
}

function inContext(rule: OrthoRule, left: string, right: string): boolean {
  return (!rule.contextLeft || new RegExp(`(?:${rule.contextLeft})$`, 'u').test(left)) &&
    (!rule.contextRight || new RegExp(`^(?:${rule.contextRight})`, 'u').test(right));
}

export function encode(phonemic: string, db: DatabaseSync = getDatabase()): { script: string; warnings: string[] } {
  const rules = rulesFor('encode', db);
  let script = '';
  for (let i = 0; i < phonemic.length;) {
    const matches = rules.filter(rule => phonemic.startsWith(rule.phonemicSeq, i) &&
      inContext(rule, phonemic.slice(0, i), phonemic.slice(i + rule.phonemicSeq.length)));
    matches.sort((a, b) => a.priority - b.priority || b.phonemicSeq.length - a.phonemicSeq.length);
    const rule = matches[0];
    if (rule) {
      script += rule.scriptSeq;
      i += rule.phonemicSeq.length;
    } else {
      const char = String.fromCodePoint(phonemic.codePointAt(i)!);
      script += char;
      i += char.length;
    }
  }
  const decoded = decode(script, db);
  const warnings = decoded.ambiguous ? ['Ambiguous script: multiple phonemic candidates.'] : [];
  if (!decoded.candidates.includes(phonemic)) warnings.push('The encoded form does not decode to the original phonemic text.');
  return { script, warnings };
}

type Piece = { text: string; start: number; end: number; rule?: OrthoRule };
export function decode(script: string, db: DatabaseSync = getDatabase()): { candidates: string[]; ambiguous: boolean } {
  const rules = rulesFor('decode', db);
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

export function checkRoundTrip(phonemic: string, db: DatabaseSync = getDatabase()): { ok: boolean; script: string; decoded: string[] } {
  const { script } = encode(phonemic, db);
  const { candidates } = decode(script, db);
  return { ok: candidates.length === 1 && candidates[0] === phonemic, script, decoded: candidates };
}

export function checkLexiconConsistency(db: DatabaseSync = getDatabase()): LexiconConsistencyReport {
  const rows = db.prepare('SELECT id, gloss, phonemic, script_form FROM lexicon ORDER BY id').all() as {
    id: number;
    gloss: string;
    phonemic: string;
    script_form: string | null;
  }[];
  const roundTripIssues: LexiconConsistencyReport['roundTripIssues'] = [];
  const forms = new Map<string, Set<string>>();
  for (const row of rows) {
    const result = checkRoundTrip(row.phonemic, db);
    const script = row.script_form ?? result.script;
    const decoded = row.script_form === null ? result.decoded : decode(script, db).candidates;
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
