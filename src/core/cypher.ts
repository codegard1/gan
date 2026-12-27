import type { DatabaseSync } from 'node:sqlite';
import { getDatabase } from '../db/client.js';

type Rule = { rule_type: string; pattern: string; replacement: string };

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
