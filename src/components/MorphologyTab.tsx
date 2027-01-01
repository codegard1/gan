'use client';

import React, { useMemo, useState } from 'react';
import { Badge, Button, Card, Switch, Text } from '@fluentui/react-components';
import { AddRegular, ArrowDownRegular, ArrowUpRegular, CopyRegular, DeleteRegular } from '@fluentui/react-icons';
import { generateForm } from '../core/cypher.js';
import { queryLexiconEntry } from '../core/lexicon.js';
import { isFeatureAnalysisOn } from '../core/grammar.js';
import { EMPTY_MORPHOLOGY, featureLabel, realizeWord } from '../core/morphology.js';
import { encodeFast } from '../core/orthography.js';
import { resolvePhonology, validatePattern } from '../core/phonology.js';
import type { ConlangStore } from '../core/store.js';
import { FEATURE_VOCABULARY, type GrammarSpec, type MorphologySpec, type MorphRealization, type MorphRule } from '../core/types.js';
import { translateSentence } from '../engine/translator.js';
import { CommitInput, Field, parseTags, SectionTitle, SelectInput } from './forms';
import { OrthoScriptView } from './OrthoScriptView';
import type { CorpusRow, OrthoRuleRow } from './types';

const REALIZATION_OPTIONS: { value: MorphRealization; label: string; formHelp: string; placeholder: string }[] = [
  { value: 'prefix', label: 'Prefix (attached before the word)', formHelp: 'The prefix, exactly as it should appear.', placeholder: 'ba' },
  { value: 'suffix', label: 'Suffix (attached after the word)', formHelp: 'The suffix, exactly as it should appear.', placeholder: 'sa' },
  { value: 'circumfix', label: 'Prefix and suffix together', formHelp: 'Both parts separated by an ellipsis or underscore: ge…t', placeholder: 'ge…t' },
  { value: 'particle_before', label: 'Separate word before it', formHelp: 'The separate word.', placeholder: 'ba' },
  { value: 'particle_after', label: 'Separate word after it', formHelp: 'The separate word.', placeholder: 'ne' },
  { value: 'particle_both', label: 'Separate words before and after', formHelp: 'Both words separated by an ellipsis or underscore: ne…pas', placeholder: 'ne…pas' },
  { value: 'particle_clause_initial', label: 'Separate word at the start of the clause', formHelp: 'The separate word.', placeholder: 'nu' },
  { value: 'particle_clause_final', label: 'Separate word at the end of the clause', formHelp: 'The separate word.', placeholder: 'ka' },
  { value: 'reduplication', label: 'The word is doubled', formHelp: 'Leave empty: the whole stem is repeated.', placeholder: '' },
  { value: 'replace', label: 'A different word replaces it', formHelp: 'The full replacement form. Usually limited to specific English words below.', placeholder: 'zeu' },
  { value: 'none', label: 'Nothing (deliberately unmarked)', formHelp: 'Leave empty. Records that this is unmarked on purpose.', placeholder: '' }
];

const HOST_OPTIONS = ['verb', 'copula', 'noun', 'pronoun', 'adjective', 'article', 'adverb'];
const SAMPLE_WORD: Record<string, string> = { verb: 'want', copula: 'be', noun: 'ball', pronoun: 'you', adjective: 'red', article: 'the', adverb: 'quickly' };

function describeRule(rule: MorphRule): string {
  const vocab = FEATURE_VOCABULARY[rule.category];
  const valueLabel = vocab?.values.find(v => v.value === rule.value)?.label.replace(/\s*\(.*\)$/, '') ?? rule.value;
  const hosts = rule.appliesTo.length > 0 ? rule.appliesTo.join(' / ') : 'any word';
  const how: Record<MorphRealization, string> = {
    prefix: `prefix ${rule.form}-`,
    suffix: `suffix -${rule.form}`,
    circumfix: `circumfix ${rule.form}`,
    particle_before: `“${rule.form}” before`,
    particle_after: `“${rule.form}” after`,
    particle_both: `“${rule.form}” around`,
    particle_clause_initial: `“${rule.form}” clause-initially`,
    particle_clause_final: `“${rule.form}” clause-finally`,
    reduplication: 'reduplication',
    replace: `replaced by “${rule.form}”`,
    none: 'unmarked'
  };
  const extra = [
    rule.lemmas.length > 0 ? `only ${rule.lemmas.join(', ')}` : '',
    rule.condition ? `when stem matches ${rule.condition}` : ''
  ].filter(Boolean).join('; ');
  return `${valueLabel} on ${hosts} → ${how[rule.realization]}${extra ? ` (${extra})` : ''}`;
}

function newRule(category = 'tense', value = 'past'): MorphRule {
  const hosts = FEATURE_VOCABULARY[category]?.hosts ?? [];
  return {
    label: '',
    category,
    value,
    appliesTo: hosts.slice(0, category === 'number' || category === 'case' ? 1 : 2),
    realization: 'suffix',
    form: '',
    condition: null,
    lemmas: [],
    slot: 1,
    priority: 100,
    enabled: true,
    notes: null
  };
}

export function MorphologyTab({
  grammar,
  onChange,
  store,
  corpus,
  orthoRules
}: {
  grammar: GrammarSpec;
  onChange: (next: GrammarSpec) => void;
  store: ConlangStore;
  corpus: CorpusRow[];
  orthoRules: OrthoRuleRow[];
}) {
  const active = isFeatureAnalysisOn(grammar);
  const spec: MorphologySpec = grammar.morphology ?? EMPTY_MORPHOLOGY;
  const ph = useMemo(() => resolvePhonology(grammar.phonology), [grammar.phonology]);
  const [selected, setSelected] = useState(0);
  const [sample, setSample] = useState('');

  const patch = (changes: Partial<MorphologySpec>) => onChange({ ...grammar, morphology: { ...spec, ...changes } });
  const setRules = (rules: MorphRule[]) => patch({ rules });
  const rule = spec.rules[selected] as MorphRule | undefined;
  const updateRule = (changes: Partial<MorphRule>) => {
    setRules(spec.rules.map((r, i) => (i === selected ? { ...r, ...changes } : r)));
  };
  const addRule = (category?: string, value?: string, pos?: string) => {
    const created = newRule(category, value);
    if (pos) created.appliesTo = [pos];
    setRules([...spec.rules, created]);
    setSelected(spec.rules.length);
  };
  const moveRule = (delta: number) => {
    const target = selected + delta;
    if (target < 0 || target >= spec.rules.length) return;
    const next = [...spec.rules];
    [next[selected], next[target]] = [next[target], next[selected]];
    setRules(next);
    setSelected(target);
  };

  // Features the translator met in the corpus that no rule expresses yet.
  const pending = useMemo(() => {
    if (!active) return [];
    const counts = new Map<string, { count: number; example: string }>();
    for (const entry of corpus) {
      try {
        for (const item of translateSentence(entry.english, { mood: 'auto' }, store).unmarkedFeatures) {
          const current = counts.get(item) ?? { count: 0, example: entry.english };
          current.count += 1;
          counts.set(item, current);
        }
      } catch {
        // A sentence that fails to translate is reported in the Corpus tab.
      }
    }
    return [...counts.entries()].map(([key, v]) => {
      const match = /^(\w+)=(\w+) on (\w+)$/.exec(key);
      return { key, count: v.count, example: v.example, category: match?.[1] ?? '', value: match?.[2] ?? '', pos: match?.[3] ?? '' };
    }).sort((a, b) => b.count - a.count);
  }, [active, corpus, store]);

  const preview = useMemo(() => {
    if (!rule) return null;
    const pos = rule.appliesTo[0] ?? 'verb';
    const english = (sample.trim() || rule.lemmas[0] || SAMPLE_WORD[pos] || 'want').toLowerCase();
    const hit = queryLexiconEntry(english, store);
    const stem = hit ? hit.entry.phonemic : generateForm(english, pos, store);
    const real = realizeWord({
      stem,
      pos,
      lemma: english,
      features: [{ category: rule.category, value: rule.value, source: 'inflection' }]
    }, { ...spec, rules: spec.rules.filter(r => r.enabled) }, ph);
    const before = real.particles.filter(p => p.placement === 'before' || p.placement === 'clause_initial').map(p => p.form);
    const after = real.particles.filter(p => p.placement === 'after' || p.placement === 'clause_final').map(p => p.form);
    const text = [...before, real.word, ...after].filter(Boolean).join(' ');
    const fired = real.outcomes.find(o => o.status === 'rule');
    const script = text ? encodeFast(text, orthoRules) : '';
    return { english, stem, real, text, script, pos, firedIndex: fired?.ruleIndex ?? null, fromLexicon: Boolean(hit) };
  }, [rule, sample, store, spec, ph, orthoRules]);

  const vocab = rule ? FEATURE_VOCABULARY[rule.category] : undefined;
  const realization = rule ? REALIZATION_OPTIONS.find(o => o.value === rule.realization) : undefined;
  const conditionError = rule ? validatePattern(rule.condition, ph) : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Card>
        <SectionTitle sub="English marks grammar with endings and helper words (walked, dogs, did not, will). The translator reads those as features. Each rule below says how one feature is expressed in your language. A feature with no rule is simply left out, and is listed under “Not yet covered” so you can come back to it.">
          How grammar is marked
        </SectionTitle>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center' }}>
          <Switch
            checked={active}
            onChange={(_, d) => {
              // Switching off pauses the analysis; the rules stay where they are.
              const { enabled: _enabled, ...rest } = spec;
              onChange({ ...grammar, morphology: d.checked ? rest : { ...rest, enabled: false } });
            }}
            label="Analyse English grammar into features"
          />
          {active && (
            <Switch
              checked={spec.lemmatizeInflections}
              onChange={(_, d) => patch({ lemmatizeInflections: d.checked })}
              label="Look up inflected words by their dictionary form (walked → walk)"
            />
          )}
        </div>
        {!active && (
          <Text size={200} className="cw-help" style={{ display: 'block', marginTop: 8 }}>
            Off: the translator keeps its original behaviour and English endings are passed through the cypher unchanged. {spec.rules.length > 0 ? `Your ${spec.rules.length} rule${spec.rules.length === 1 ? ' is' : 's are'} kept; turn this on to use them again.` : 'Turn this on to start using the forms on this page.'}
          </Text>
        )}
      </Card>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 1fr) minmax(360px, 1.5fr)', gap: 16, alignItems: 'start' }}>
        <Card>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <Text weight="semibold" size={400}>Rules ({spec.rules.length})</Text>
            <Button size="small" appearance="primary" icon={<AddRegular />} onClick={() => addRule()}>New rule</Button>
          </div>
          {spec.rules.length === 0 ? (
            <Text size={200} className="cw-muted">No rules yet. Add the first one, for example how the past tense or the plural is formed.</Text>
          ) : (
            <div className="cw-rule-list">
              {spec.rules.map((r, i) => (
                <button
                  key={i}
                  type="button"
                  className={`cw-rule-item${r.enabled ? '' : ' cw-rule-off'}`}
                  aria-current={i === selected}
                  onClick={() => setSelected(i)}
                >
                  <Badge size="small" appearance="tint" color="brand">{r.label.trim() || featureLabel(r)}</Badge>
                  <span style={{ flex: 1 }}>{describeRule(r)}</span>
                </button>
              ))}
            </div>
          )}

          {pending.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <Text size={200} weight="semibold" style={{ display: 'block', marginBottom: 6 }}>
                Not yet covered (found in your corpus sentences; click to add a rule):
              </Text>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {pending.map(p => (
                  <button key={p.key} type="button" className="cw-chip cw-chip-warn" title={`e.g. “${p.example}”`} onClick={() => addRule(p.category, p.value, p.pos)}>
                    {p.value.replace(/_/g, ' ')} on {p.pos} <span style={{ opacity: 0.7 }}>×{p.count}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </Card>

        <Card>
          {!rule ? (
            <Text size={200} className="cw-muted">Select a rule on the left, or create a new one.</Text>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                <Text weight="semibold" size={400}>Rule {selected + 1}</Text>
                <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  <Switch checked={rule.enabled} onChange={(_, d) => updateRule({ enabled: d.checked })} label="Active" />
                  <Button size="small" appearance="subtle" icon={<ArrowUpRegular />} disabled={selected === 0} onClick={() => moveRule(-1)} aria-label="Move rule up" />
                  <Button size="small" appearance="subtle" icon={<ArrowDownRegular />} disabled={selected === spec.rules.length - 1} onClick={() => moveRule(1)} aria-label="Move rule down" />
                  <Button size="small" appearance="subtle" icon={<CopyRegular />} onClick={() => { setRules([...spec.rules, { ...rule }]); setSelected(spec.rules.length); }}>Duplicate</Button>
                  <Button size="small" appearance="subtle" icon={<DeleteRegular />} onClick={() => { setRules(spec.rules.filter((_, i) => i !== selected)); setSelected(Math.max(0, selected - 1)); }}>Delete</Button>
                </div>
              </div>

              <div className="cw-field-row">
                <Field label="What is being marked">
                  <SelectInput
                    value={rule.category}
                    options={Object.entries(FEATURE_VOCABULARY).map(([value, v]) => ({ value, label: v.label }))}
                    onChange={category => {
                      const next = FEATURE_VOCABULARY[category];
                      updateRule({ category, value: next.values[0].value, appliesTo: next.hosts.slice(0, 1) });
                    }}
                  />
                </Field>
                <Field label="Which value">
                  <SelectInput
                    value={rule.value}
                    options={(vocab?.values ?? []).map(v => ({ value: v.value, label: v.label }))}
                    onChange={value => updateRule({ value })}
                  />
                </Field>
              </div>

              <div className="cw-field-row">
                <Field label="On which words" help="Leave all unticked for any word that carries the feature.">
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, paddingTop: 4 }}>
                    {HOST_OPTIONS.map(host => (
                      <label key={host} style={{ display: 'inline-flex', gap: 4, alignItems: 'center', fontSize: '0.84rem' }}>
                        <input
                          type="checkbox"
                          checked={rule.appliesTo.includes(host)}
                          onChange={e => updateRule({ appliesTo: e.target.checked ? [...rule.appliesTo, host] : rule.appliesTo.filter(h => h !== host) })}
                        />
                        {host}
                      </label>
                    ))}
                  </div>
                </Field>
              </div>

              <div className="cw-field-row">
                <Field label="How it is expressed">
                  <SelectInput
                    value={rule.realization}
                    options={REALIZATION_OPTIONS.map(o => ({ value: o.value, label: o.label }))}
                    onChange={v => updateRule({ realization: v as MorphRealization })}
                  />
                </Field>
                <Field label="Form" help={realization?.formHelp} width={220}>
                  <CommitInput
                    mono
                    value={rule.form}
                    placeholder={realization?.placeholder}
                    disabled={rule.realization === 'none' || rule.realization === 'reduplication'}
                    onCommit={form => updateRule({ form })}
                  />
                </Field>
              </div>

              <details style={{ marginBottom: 12 }} open={Boolean(rule.condition || rule.lemmas.length > 0 || rule.slot !== 1 || rule.label || rule.notes)}>
                <summary style={{ cursor: 'pointer', fontSize: '0.84rem', fontWeight: 600, marginBottom: 8 }}>
                  Exceptions and fine detail
                </summary>
                <div className="cw-field-row">
                  <Field label="Only when the stem matches" help="A sound pattern on the word this attaches to. {V}$ = ends in a vowel, ^{C} = starts with a consonant. Leave empty for the general case. A rule with a condition is tried before one without.">
                    <CommitInput mono value={rule.condition ?? ''} placeholder="{V}$" onCommit={text => updateRule({ condition: text || null })} />
                    {conditionError && <span className="cw-field-help" style={{ color: 'var(--colorPaletteRedForeground1)' }}>{conditionError}</span>}
                  </Field>
                  <Field label="Only for these English words" help="Dictionary forms, separated by commas. For irregular words: a rule limited to specific words is tried first.">
                    <CommitInput value={rule.lemmas.join(', ')} placeholder="go, be" onCommit={text => updateRule({ lemmas: parseTags(text).map(t => t.toLowerCase()) })} />
                  </Field>
                </div>
                <div className="cw-field-row">
                  <Field label="Distance from the word" width={170} help="1 = right next to it. Use 2, 3… to order several affixes or particles.">
                    <CommitInput type="number" value={String(rule.slot)} onCommit={text => updateRule({ slot: Math.max(1, Math.trunc(Number(text)) || 1) })} />
                  </Field>
                  <Field label="Gloss label" width={170} help={`Shown in the interlinear line. Default: ${featureLabel(rule)}`}>
                    <CommitInput value={rule.label} placeholder={featureLabel(rule)} onCommit={label => updateRule({ label })} />
                  </Field>
                  <Field label="Notes">
                    <CommitInput value={rule.notes ?? ''} placeholder="Anything worth remembering about this rule" onCommit={text => updateRule({ notes: text || null })} />
                  </Field>
                </div>
              </details>

              {preview && (
                <div className="cw-output-box">
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 6 }}>
                    <Text size={200} weight="semibold">Preview with the English word</Text>
                    <div style={{ width: 160 }}>
                      <CommitInput value={sample} placeholder={preview.english} onCommit={setSample} ariaLabel="Preview word" />
                    </div>
                    <Text size={200} className="cw-muted">
                      stem <span className="cw-mono">{preview.stem}</span> ({preview.fromLexicon ? 'lexicon' : 'cypher'})
                    </Text>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
                    <span className="cw-mono" style={{ fontSize: '1.15rem', fontWeight: 700 }}>{preview.text || '—'}</span>
                    {preview.script && preview.script !== preview.text && (
                      <OrthoScriptView script={preview.script} rules={orthoRules} size={20} />
                    )}
                  </div>
                  {preview.real.morphemes.length > 1 && (
                    <div className="cw-span-strip" style={{ marginTop: 6 }}>
                      {preview.real.morphemes.map((m, i) => (
                        <span key={i} className={`cw-cspan ${m.kind === 'stem' ? 'cw-morph-stem' : 'cw-cspan-affix'}`}>
                          <span>{m.text}</span>
                          <span className="cw-cspan-rule">{m.kind === 'stem' ? 'stem' : m.label}</span>
                        </span>
                      ))}
                    </div>
                  )}
                  {preview.real.soundSteps.map((s, i) => (
                    <div key={i} style={{ fontSize: '0.78rem', marginTop: 4 }}>
                      Sound rule <strong>{s.rule.name || s.ruleIndex + 1}</strong>: <span className="cw-mono">{s.before} → {s.after}</span>
                    </div>
                  ))}
                  {preview.firedIndex !== null && preview.firedIndex !== selected && (
                    <div style={{ fontSize: '0.78rem', marginTop: 4, color: 'var(--colorPaletteMarigoldForeground1)' }}>
                      For this word, rule {preview.firedIndex + 1} wins instead ({describeRule(spec.rules[preview.firedIndex])}).
                    </div>
                  )}
                  {preview.firedIndex === null && (
                    <div style={{ fontSize: '0.78rem', marginTop: 4, color: 'var(--colorPaletteMarigoldForeground1)' }}>
                      No active rule matches this word: check the “on which words”, condition and word list.
                    </div>
                  )}
                  {preview.real.errors.map((e, i) => (
                    <div key={i} style={{ fontSize: '0.78rem', color: 'var(--colorPaletteRedForeground1)' }}>{e}</div>
                  ))}
                </div>
              )}
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
