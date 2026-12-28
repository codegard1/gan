import type { DatabaseSync } from 'node:sqlite';
import { getDatabase } from '../db/client.js';
import { CypherRuleSchema, type CypherRule, type CypherRuleInput, type CypherRuleType } from './types.js';

type StoredRuleRow = {
  id: number;
  rule_type: CypherRuleType;
  pattern: string;
  replacement: string;
  priority: number;
  enabled: number;
  notes: string | null;
};

export type StoredCypherRule = CypherRule & { id: number };

export function listCypherRules(db: DatabaseSync = getDatabase()): StoredCypherRule[] {
  const rows = db.prepare('SELECT id, rule_type, pattern, replacement, priority, enabled, notes FROM cypher_rules ORDER BY priority, id').all() as StoredRuleRow[];
  return rows.map(row => ({
    id: row.id,
    ruleType: row.rule_type,
    pattern: row.pattern,
    replacement: row.replacement,
    priority: row.priority,
    enabled: row.enabled === 1,
    notes: row.notes
  }));
}

export function createCypherRule(input: CypherRuleInput, db: DatabaseSync = getDatabase()): number {
  const rule = CypherRuleSchema.parse(input);
  const result = db.prepare(`INSERT INTO cypher_rules (rule_type, pattern, replacement, priority, enabled, notes)
    VALUES (?, ?, ?, ?, ?, ?)`)
    .run(rule.ruleType, rule.pattern, rule.replacement, rule.priority, Number(rule.enabled), rule.notes ?? null);
  return Number(result.lastInsertRowid);
}

export function updateCypherRule(id: number, input: CypherRuleInput, db: DatabaseSync = getDatabase()): boolean {
  const rule = CypherRuleSchema.parse(input);
  const result = db.prepare(`UPDATE cypher_rules
    SET rule_type = ?, pattern = ?, replacement = ?, priority = ?, enabled = ?, notes = ?
    WHERE id = ?`)
    .run(rule.ruleType, rule.pattern, rule.replacement, rule.priority, Number(rule.enabled), rule.notes ?? null, id);
  return Number(result.changes) > 0;
}

export function deleteCypherRule(id: number, db: DatabaseSync = getDatabase()): boolean {
  const result = db.prepare('DELETE FROM cypher_rules WHERE id = ?').run(id);
  return Number(result.changes) > 0;
}

export type CypherRuleRef = {
  id: number;
  ruleType: CypherRuleType;
  pattern: string;
  replacement: string;
  priority: number;
};

export type CypherSpan = {
  inputStart: number;
  inputEnd: number;
  inputText: string;
  outputStart: number;
  outputEnd: number;
  outputText: string;
  rule: CypherRuleRef | null;
};

export type CypherSoundChangeStep = {
  rule: CypherRuleRef;
  input: string;
  output: string;
  spans: CypherSpan[];
};

export type CypherTierTrace = {
  priority: number;
  input: string;
  output: string;
  spans: CypherSpan[];
  soundChanges: CypherSoundChangeStep[];
};

export type CypherTrace = {
  input: string;
  output: string;
  tiers: CypherTierTrace[];
};

function toRuleRef(row: StoredRuleRow): CypherRuleRef {
  return {
    id: row.id,
    ruleType: row.rule_type,
    pattern: row.pattern,
    replacement: row.replacement,
    priority: row.priority
  };
}

function applySoundChangeWithTrace(text: string, rule: CypherRuleRef): CypherSoundChangeStep {
  const regex = new RegExp(rule.pattern, 'g');
  const spans: CypherSpan[] = [];
  let output = '';
  let lastEnd = 0;

  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const start = match.index;
    const matchText = match[0];
    const end = start + matchText.length;

    if (start > lastEnd) {
      const passthrough = text.slice(lastEnd, start);
      const outStart = output.length;
      output += passthrough;
      spans.push({
        inputStart: lastEnd,
        inputEnd: start,
        inputText: passthrough,
        outputStart: outStart,
        outputEnd: output.length,
        outputText: passthrough,
        rule: null
      });
    }

    const replaced = matchText.replace(new RegExp(rule.pattern), rule.replacement);
    const outStart = output.length;
    output += replaced;
    spans.push({
      inputStart: start,
      inputEnd: end,
      inputText: matchText,
      outputStart: outStart,
      outputEnd: output.length,
      outputText: replaced,
      rule
    });

    lastEnd = end;
    if (matchText.length === 0) {
      regex.lastIndex += 1;
      if (regex.lastIndex > text.length) break;
    }
  }

  if (lastEnd < text.length) {
    const tail = text.slice(lastEnd);
    const outStart = output.length;
    output += tail;
    spans.push({
      inputStart: lastEnd,
      inputEnd: text.length,
      inputText: tail,
      outputStart: outStart,
      outputEnd: output.length,
      outputText: tail,
      rule: null
    });
  }

  return { rule, input: text, output, spans };
}

export function traceCypherForm(input: string, _pos?: string, db: DatabaseSync = getDatabase()): CypherTrace {
  const rows = db.prepare('SELECT id, rule_type, pattern, replacement, priority, enabled, notes FROM cypher_rules WHERE enabled = 1 ORDER BY priority, id').all() as StoredRuleRow[];

  const tiers: CypherTierTrace[] = [];
  if (rows.length === 0) {
    return { input, output: input, tiers };
  }

  const tierGroups: { priority: number; rules: StoredRuleRow[] }[] = [];
  for (const row of rows) {
    const last = tierGroups[tierGroups.length - 1];
    if (last && last.priority === row.priority) {
      last.rules.push(row);
    } else {
      tierGroups.push({ priority: row.priority, rules: [row] });
    }
  }

  let current = input;
  for (const group of tierGroups) {
    const tierInput = current;
    const prefixRules = group.rules.filter(r => r.rule_type === 'prefix');
    const suffixRules = group.rules.filter(r => r.rule_type === 'suffix');
    const charMapRules = group.rules
      .filter(r => r.rule_type === 'char_map' && r.pattern.length > 0)
      .sort((a, b) => b.pattern.length - a.pattern.length || a.id - b.id);
    const soundChangeRules = group.rules.filter(r => r.rule_type === 'sound_change');

    // 1. Match prefix rules against the start of tierInput
    let stemStart = 0;
    const prefixOutSpans: { inputStart: number; inputEnd: number; inputText: string; outputText: string; rule: CypherRuleRef }[] = [];
    for (const r of prefixRules) {
      if (r.pattern.length === 0) {
        prefixOutSpans.push({ inputStart: stemStart, inputEnd: stemStart, inputText: '', outputText: r.replacement, rule: toRuleRef(r) });
      } else if (tierInput.startsWith(r.pattern, stemStart)) {
        prefixOutSpans.push({ inputStart: stemStart, inputEnd: stemStart + r.pattern.length, inputText: r.pattern, outputText: r.replacement, rule: toRuleRef(r) });
        stemStart += r.pattern.length;
      }
    }

    // 2. Match suffix rules against the end of the remaining stem
    let stemEnd = tierInput.length;
    const suffixOutSpans: { inputStart: number; inputEnd: number; inputText: string; outputText: string; rule: CypherRuleRef }[] = [];
    for (const r of suffixRules) {
      if (r.pattern.length === 0) {
        suffixOutSpans.push({ inputStart: stemEnd, inputEnd: stemEnd, inputText: '', outputText: r.replacement, rule: toRuleRef(r) });
      } else {
        const remainingLen = stemEnd - stemStart;
        if (remainingLen >= r.pattern.length && tierInput.slice(stemEnd - r.pattern.length, stemEnd) === r.pattern) {
          suffixOutSpans.unshift({ inputStart: stemEnd - r.pattern.length, inputEnd: stemEnd, inputText: r.pattern, outputText: r.replacement, rule: toRuleRef(r) });
          stemEnd -= r.pattern.length;
        }
      }
    }

    // 3. Apply all char_map rules in this priority tier simultaneously in a single left-to-right pass
    const spans: CypherSpan[] = [];
    let out = '';

    for (const ps of prefixOutSpans) {
      const outStart = out.length;
      out += ps.outputText;
      spans.push({
        inputStart: ps.inputStart,
        inputEnd: ps.inputEnd,
        inputText: ps.inputText,
        outputStart: outStart,
        outputEnd: out.length,
        outputText: ps.outputText,
        rule: ps.rule
      });
    }

    for (let i = stemStart; i < stemEnd;) {
      const matched = charMapRules.find(r => i + r.pattern.length <= stemEnd && tierInput.startsWith(r.pattern, i));
      if (matched) {
        const outStart = out.length;
        out += matched.replacement;
        spans.push({
          inputStart: i,
          inputEnd: i + matched.pattern.length,
          inputText: matched.pattern,
          outputStart: outStart,
          outputEnd: out.length,
          outputText: matched.replacement,
          rule: toRuleRef(matched)
        });
        i += matched.pattern.length;
      } else {
        const char = String.fromCodePoint(tierInput.codePointAt(i)!);
        const outStart = out.length;
        out += char;
        spans.push({
          inputStart: i,
          inputEnd: i + char.length,
          inputText: char,
          outputStart: outStart,
          outputEnd: out.length,
          outputText: char,
          rule: null
        });
        i += char.length;
      }
    }

    for (const ss of suffixOutSpans) {
      const outStart = out.length;
      out += ss.outputText;
      spans.push({
        inputStart: ss.inputStart,
        inputEnd: ss.inputEnd,
        inputText: ss.inputText,
        outputStart: outStart,
        outputEnd: out.length,
        outputText: ss.outputText,
        rule: ss.rule
      });
    }

    // 4. Apply sound_change regex rules sequentially within this tier
    const soundChanges: CypherSoundChangeStep[] = [];
    let afterTier = out;
    for (const sc of soundChangeRules) {
      const step = applySoundChangeWithTrace(afterTier, toRuleRef(sc));
      soundChanges.push(step);
      afterTier = step.output;
    }

    tiers.push({
      priority: group.priority,
      input: tierInput,
      output: afterTier,
      spans,
      soundChanges
    });
    current = afterTier;
  }

  return { input, output: current, tiers };
}

export function generateForm(input: string, pos?: string, db: DatabaseSync = getDatabase()): string {
  return traceCypherForm(input, pos, db).output;
}
