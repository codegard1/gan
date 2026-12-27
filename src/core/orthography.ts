import type { DatabaseSync } from 'node:sqlite';
import { getDatabase } from '../db/client.js';
import type { OrthoRule } from './types.js';

type Row = { phonemic_seq: string; script_seq: string; context_left: string | null; context_right: string | null; priority: number; direction: 'encode' | 'decode' | 'both' };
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
