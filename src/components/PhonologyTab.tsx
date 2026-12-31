'use client';

import React, { useMemo, useState } from 'react';
import { Badge, Card, Switch, Text } from '@fluentui/react-components';
import {
  analyseInventoryCoverage,
  applyWordRules,
  checkPhonotactics,
  EMPTY_PHONOLOGY,
  resolvePhonology,
  segmentWord,
  syllabify,
  toIpa,
  validatePattern
} from '../core/phonology.js';
import type { GrammarSpec, Phoneme, PhonemeClass, PhonologySpec, PhonotacticConstraint, SoundRule } from '../core/types.js';
import { CommitInput, EditableGrid, Field, parseTags, SectionTitle, SelectInput, type GridColumn } from './forms';
import type { LexiconRow } from './types';

const VOWEL_LIKE = /^[aeiouyãõáéíóúàèìòùâêîôûäëïöüəɛɔæøɨʉɯ]/i;

const PHONEME_COLUMNS: GridColumn<Phoneme>[] = [
  { key: 'symbol', label: 'Written as', kind: 'text', mono: true, width: 110, placeholder: 'ts', hint: 'Exactly as typed in the lexicon. May be more than one character.' },
  { key: 'ipa', label: 'IPA (optional)', kind: 'text', mono: true, width: 130 },
  { key: 'kind', label: 'Type', kind: 'select', width: 130, options: [{ value: 'consonant', label: 'Consonant' }, { value: 'vowel', label: 'Vowel' }] },
  { key: 'notes', label: 'Notes', kind: 'text' }
];

const CLASS_COLUMNS: GridColumn<PhonemeClass>[] = [
  { key: 'name', label: 'Name', kind: 'text', mono: true, width: 120, placeholder: 'N', hint: 'Starts with a capital letter. Used in rules as {N}.' },
  { key: 'members', label: 'Members', kind: 'tags', mono: true, placeholder: 'm, n' },
  { key: 'notes', label: 'Notes', kind: 'text', placeholder: 'e.g. nasals' }
];

const CONSTRAINT_COLUMNS: GridColumn<PhonotacticConstraint>[] = [
  { key: 'pattern', label: 'Not allowed', kind: 'text', mono: true, width: 220, placeholder: '{C}{C}{C}' },
  { key: 'message', label: 'Why', kind: 'text', placeholder: 'No clusters of three consonants' }
];

const RULE_COLUMNS: GridColumn<SoundRule>[] = [
  { key: 'enabled', label: 'On', kind: 'checkbox', width: 40 },
  { key: 'name', label: 'Name', kind: 'text', width: 150, placeholder: 'w-glide' },
  { key: 'target', label: 'This', kind: 'text', mono: true, width: 110, placeholder: 'nothing', hint: 'What changes. Leave empty to insert something.' },
  { key: 'replacement', label: 'Becomes', kind: 'text', mono: true, width: 110, placeholder: 'nothing' },
  { key: 'left', label: 'After', kind: 'text', mono: true, width: 100, placeholder: 'a+', hint: 'What must come before it.' },
  { key: 'right', label: 'Before', kind: 'text', mono: true, width: 100, placeholder: '{V}', hint: 'What must come after it.' },
  { key: 'scope', label: 'Applies', kind: 'select', width: 150, options: [{ value: 'word', label: 'Inside a word' }, { value: 'phrase', label: 'Across words' }] },
  { key: 'notes', label: 'Notes', kind: 'text' }
];

export function PhonologyTab({
  grammar,
  onChange,
  lexicon
}: {
  grammar: GrammarSpec;
  onChange: (next: GrammarSpec) => void;
  lexicon: LexiconRow[];
}) {
  const spec: PhonologySpec = grammar.phonology ?? EMPTY_PHONOLOGY;
  const ph = useMemo(() => resolvePhonology(spec), [spec]);
  const patch = (changes: Partial<PhonologySpec>) => onChange({ ...grammar, phonology: { ...spec, ...changes } });

  const [testWord, setTestWord] = useState('ba+ef');
  const [includeBackfilled, setIncludeBackfilled] = useState(false);

  const authored = useMemo(
    () => lexicon.filter(row => includeBackfilled || (row.isOverride && row.notes !== 'backfilled')),
    [lexicon, includeBackfilled]
  );
  const coverage = useMemo(() => analyseInventoryCoverage(authored.map(r => r.phonemic), ph), [authored, ph]);
  const conformance = useMemo(() => {
    if (spec.phonemes.length === 0) return [];
    const out: { gloss: string; phonemic: string; issues: string[] }[] = [];
    for (const row of authored) {
      const issues = checkPhonotactics(row.phonemic, ph);
      if (issues.length > 0) out.push({ gloss: row.gloss, phonemic: row.phonemic, issues: issues.map(i => i.message) });
    }
    return out;
  }, [authored, ph, spec.phonemes.length]);

  const test = useMemo(() => {
    const words = testWord.trim().split(/\s+/).filter(Boolean);
    return words.map(word => {
      const joined = applyWordRules(word.split('+'), ph);
      const segments = segmentWord(joined.output, ph);
      const syllables = syllabify(segments, ph);
      return {
        input: word,
        output: joined.output,
        steps: joined.steps,
        errors: joined.errors,
        segments,
        syllables,
        ipa: toIpa(joined.output, ph),
        issues: checkPhonotactics(joined.output, ph)
      };
    });
  }, [testWord, ph]);

  const duplicateSymbols = useMemo(() => {
    const seen = new Set<string>();
    const dup = new Set<string>();
    for (const p of spec.phonemes) {
      if (seen.has(p.symbol)) dup.add(p.symbol);
      seen.add(p.symbol);
    }
    return dup;
  }, [spec.phonemes]);

  const addPhoneme = (symbol: string) => {
    patch({ phonemes: [...spec.phonemes, { symbol, ipa: null, kind: VOWEL_LIKE.test(symbol) ? 'vowel' : 'consonant', notes: null }] });
  };

  const patternError = (...patterns: (string | null | undefined)[]): string | null => {
    for (const p of patterns) {
      const err = validatePattern(p, ph);
      if (err) return `Pattern "${p}": ${err}`;
    }
    return null;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Card>
        <SectionTitle sub="Every sound of the language, written the way you type it in the lexicon. Multi-character sounds (ts, y') are matched before single characters. Start with what you know; add the rest later.">
          Sound inventory ({spec.phonemes.length})
        </SectionTitle>
        <EditableGrid
          rows={spec.phonemes}
          columns={PHONEME_COLUMNS}
          onChange={phonemes => patch({ phonemes })}
          makeRow={(): Phoneme => ({ symbol: '', ipa: null, kind: 'consonant', notes: null })}
          addLabel="Add sound"
          emptyText="No sounds entered yet. Add them one at a time, or use the suggestions below."
          rowError={row => (!row.symbol ? 'Enter how this sound is written.' : duplicateSymbols.has(row.symbol) ? `"${row.symbol}" is listed more than once.` : null)}
        />
        {coverage.unknownSegments.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <Text size={200} weight="semibold" style={{ display: 'block', marginBottom: 6 }}>
              Characters used in {includeBackfilled ? 'the lexicon' : 'your hand-entered words'} that are not in the inventory (click to add):
            </Text>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {coverage.unknownSegments.slice(0, 60).map(u => (
                <button key={u.segment} type="button" className="cw-chip cw-chip-warn" onClick={() => addPhoneme(u.segment)} title={`Used ${u.count}× — e.g. ${u.example}`}>
                  <span className="cw-mono" style={{ fontWeight: 700 }}>{u.segment}</span>
                  <span style={{ opacity: 0.7 }}>×{u.count}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        {spec.phonemes.length > 0 && coverage.unusedPhonemes.length > 0 && (
          <Text size={200} className="cw-help" style={{ display: 'block', marginTop: 10 }}>
            Not yet used by any {includeBackfilled ? '' : 'hand-entered '}word: <span className="cw-mono">{coverage.unusedPhonemes.join(' ')}</span>
          </Text>
        )}
      </Card>

      <div className="cw-form-grid">
        <Card>
          <SectionTitle sub={<>Groups of sounds you can refer to in rules. <code>{'{C}'}</code> (all consonants) and <code>{'{V}'}</code> (all vowels) exist automatically.</>}>
            Sound classes
          </SectionTitle>
          <EditableGrid
            rows={spec.classes}
            columns={CLASS_COLUMNS}
            onChange={classes => patch({ classes })}
            makeRow={() => ({ name: '', members: [], notes: null })}
            addLabel="Add class"
            emptyText="Optional. Add a class when a rule needs a group such as nasals or stops."
            rowError={row => {
              if (!/^[A-Z][A-Za-z0-9]*$/.test(row.name)) return 'Class names start with a capital letter (N, Stop, Glide).';
              const unknown = row.members.filter(m => !ph.bySymbol.has(m));
              return unknown.length > 0 ? `Not in the inventory: ${unknown.join(', ')}` : null;
            }}
          />
        </Card>

        <Card>
          <SectionTitle sub={<>Which shapes a syllable may take, written with class names. Brackets mark optional parts: <code>(C)V(C)</code>. Longer class names go in braces: <code>C{'{Glide}'}V</code>.</>}>
            Syllables and stress
          </SectionTitle>
          <div className="cw-field-row">
            <Field label="Allowed syllable shapes" help="Separate with commas. Leave empty to skip syllable checking.">
              <CommitInput
                mono
                value={spec.syllableShapes.join(', ')}
                placeholder="(C)V(C)"
                onCommit={text => patch({ syllableShapes: parseTags(text) })}
              />
            </Field>
            <Field label="Stress falls on" width={200} help="Shown in the IPA line only.">
              <SelectInput
                value={spec.stress}
                onChange={v => patch({ stress: v as PhonologySpec['stress'] })}
                options={[
                  { value: 'none', label: 'Not marked' },
                  { value: 'initial', label: 'First syllable' },
                  { value: 'penultimate', label: 'Second-to-last syllable' },
                  { value: 'final', label: 'Last syllable' }
                ]}
              />
            </Field>
          </div>
          <SectionTitle sub="Sequences that never occur. Used only to flag words; nothing is changed automatically.">Forbidden sequences</SectionTitle>
          <EditableGrid
            rows={spec.forbidden}
            columns={CONSTRAINT_COLUMNS}
            onChange={forbidden => patch({ forbidden })}
            makeRow={() => ({ pattern: '', message: null })}
            addLabel="Add constraint"
            emptyText="Optional."
            rowError={row => (row.pattern ? patternError(row.pattern) : 'Enter a pattern.')}
          />
        </Card>
      </div>

      <Card>
        <SectionTitle sub="What happens to sounds when pieces of a word, or neighbouring words, come together. Rules run top to bottom.">
          Sound rules ({spec.rules.length})
        </SectionTitle>
        <div className="cw-notation">
          Read each row as: <strong>This</strong> becomes <strong>Becomes</strong> when it comes <strong>After</strong> … and <strong>Before</strong> ….{' '}
          <code>+</code> is the join between a stem and an affix, <code>#</code> is the edge of a word, <code>{'{V}'}</code> is any vowel, <code>{'{C}'}</code> any consonant.{' '}
          Example: This <em>(empty)</em>, Becomes <code>w</code>, After <code>a+</code>, Before <code>{'{V}'}</code> turns <code>ba+ef</code> into <code>bawef</code>.{' '}
          Rules that mention <code>+</code> run first, while the joins are still visible; the rest then run on the finished word.
          Patterns are regular expressions, so <code>(a|e)</code>, <code>[td]</code> and <code>$1</code> in “Becomes” also work.
        </div>
        <EditableGrid
          rows={spec.rules}
          columns={RULE_COLUMNS}
          onChange={rules => patch({ rules })}
          makeRow={(): SoundRule => ({ name: '', target: '', replacement: '', left: null, right: null, scope: 'word', enabled: true, notes: null })}
          allowReorder
          addLabel="Add sound rule"
          emptyText="No sound rules yet. Add one whenever you notice a change that happens at a join."
          rowError={row => {
            if (!row.target && !row.left && !row.right) return 'Fill in “This”, or at least one of “After” / “Before”.';
            return patternError(row.target, row.left, row.right);
          }}
        />
      </Card>

      <div className="cw-form-grid">
        <Card>
          <SectionTitle sub={<>Type a word to see how it is read. Use <code>+</code> between pieces to test what happens at a join.</>}>Try it</SectionTitle>
          <CommitInput mono value={testWord} placeholder="ba+ef" onCommit={setTestWord} ariaLabel="Test word" />
          {test.map((t, i) => (
            <div key={i} className="cw-output-box">
              <div className="cw-mono" style={{ fontWeight: 700, fontSize: '1rem' }}>
                {t.input}{t.output !== t.input.replace(/\+/g, '') || t.input.includes('+') ? ` → ${t.output}` : ''}
              </div>
              {t.steps.map((s, si) => (
                <div key={si} style={{ fontSize: '0.78rem' }}>
                  <span className="cw-mono">{s.before} → {s.after}</span>
                  <span className="cw-muted"> ({s.rule.name || `rule ${s.ruleIndex + 1}`})</span>
                </div>
              ))}
              {spec.phonemes.length > 0 && (
                <>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                    {t.segments.map((seg, si) => (
                      <span key={si} className={`cw-chip${seg.phoneme ? '' : ' cw-chip-warn'}`} title={seg.phoneme ? seg.phoneme.kind : 'Not in the inventory'}>
                        <span className="cw-mono">{seg.text}</span>
                        <span style={{ opacity: 0.6, fontSize: '0.68rem' }}>{seg.phoneme ? (seg.phoneme.kind === 'vowel' ? 'V' : 'C') : '?'}</span>
                      </span>
                    ))}
                  </div>
                  <div style={{ marginTop: 6, fontSize: '0.82rem' }}>
                    IPA: <span className="cw-mono">/{t.ipa}/</span>
                    {t.syllables && <> · Syllables: <span className="cw-mono">{t.syllables.map(s => s.map(x => x.text).join('')).join(' · ')}</span></>}
                  </div>
                </>
              )}
              {[...t.errors, ...t.issues.map(x => x.message)].map((msg, mi) => (
                <div key={mi} style={{ fontSize: '0.78rem', color: 'var(--colorPaletteMarigoldForeground1)' }}>{msg}</div>
              ))}
            </div>
          ))}
        </Card>

        <Card>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
            <SectionTitle sub="Words in the lexicon that break the inventory, syllable shapes or forbidden sequences above.">
              Lexicon check
            </SectionTitle>
            <Switch
              checked={includeBackfilled}
              onChange={(_, d) => setIncludeBackfilled(d.checked)}
              label="Include cypher-generated words"
            />
          </div>
          {spec.phonemes.length === 0 ? (
            <Text size={200} className="cw-muted">Add sounds to the inventory to enable this check.</Text>
          ) : conformance.length === 0 ? (
            <Badge appearance="tint" color="success">All {authored.length} words conform</Badge>
          ) : (
            <>
              <Badge appearance="tint" color="warning">{conformance.length} of {authored.length} words need a look</Badge>
              <div style={{ maxHeight: 280, overflowY: 'auto', marginTop: 8 }}>
                {conformance.slice(0, 80).map((c, i) => (
                  <div key={i} style={{ fontSize: '0.8rem', padding: '4px 0', borderTop: i ? '1px solid var(--colorNeutralStroke2)' : undefined }}>
                    <strong>{c.gloss}</strong> <span className="cw-mono">{c.phonemic}</span>
                    <div className="cw-help">{c.issues.join(' · ')}</div>
                  </div>
                ))}
                {conformance.length > 80 && <Text size={200} className="cw-muted">…and {conformance.length - 80} more.</Text>}
              </div>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
