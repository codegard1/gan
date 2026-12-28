import type { DatabaseSync } from 'node:sqlite';
import { getDatabase } from '../db/client.js';
import { CypherRuleSchema, type CypherRule, type CypherRuleInput, type CypherRuleType } from './types.js';

type Rule = { rule_type: string; pattern: string; replacement: string };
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

export function generateForm(input: string, _pos?: string, db: DatabaseSync = getDatabase()): string {
  const rules = db.prepare('SELECT rule_type, pattern, replacement FROM cypher_rules WHERE enabled = 1 ORDER BY priority, id').all() as Rule[];
  return rules.reduce((form, rule) => {
    switch (rule.rule_type) {
      case 'char_map': return rule.pattern ? form.split(rule.pattern).join(rule.replacement) : form;
      case 'prefix': return rule.replacement + form;
      case 'suffix': return form + rule.replacement;
      case 'sound_change': return form.replace(new RegExp(rule.pattern, 'g'), rule.replacement);
      default: return form;
    }
  }, input);
}
