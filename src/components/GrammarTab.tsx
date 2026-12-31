'use client';

import React from 'react';
import { Card, Switch } from '@fluentui/react-components';
import { resolveNounPhraseOrder } from '../core/grammar.js';
import { SyntaxSchema, type GrammarSpec, type NpSlot, type PronounForm, type SyntaxSpec } from '../core/types.js';
import { ParametersCard } from './ParametersCard';
import { CommitInput, EditableGrid, Field, OrderList, SectionTitle, SelectInput, type GridColumn } from './forms';

const CLAUSE_LABELS: Record<string, string> = {
  verb: 'Verb',
  subject: 'Subject',
  object: 'Object',
  indirect: 'Recipient (give ME the ball)',
  oblique: 'Adposition phrases (with the dog)'
};

const NP_LABELS: Record<string, string> = {
  article: 'Article (the, a)',
  demonstrative: 'Demonstrative (this, those)',
  possessor: 'Possessor (my, the man\'s)',
  numeral: 'Number (two)',
  adjective: 'Adjective (red)',
  noun: 'Noun'
};

const AGREEMENT_FEATURES = [
  { value: 'number', label: 'Number' },
  { value: 'case', label: 'Case / role' },
  { value: 'definiteness', label: 'Definiteness' }
];
const AGREEMENT_TARGETS = ['adjective', 'article', 'demonstrative', 'numeral'];

const PRONOUN_COLUMNS: GridColumn<PronounForm>[] = [
  { key: 'person', label: 'Person', kind: 'select', width: 110, options: [{ value: '1', label: '1st (I / we)' }, { value: '2', label: '2nd (you)' }, { value: '3', label: '3rd (he / she / it / they)' }] },
  { key: 'number', label: 'Number', kind: 'select', width: 110, options: [{ value: 'sg', label: 'Singular' }, { value: 'pl', label: 'Plural' }] },
  { key: 'gender', label: 'Gender', kind: 'select', width: 120, options: [{ value: 'any', label: 'Any' }, { value: 'm', label: 'Masculine (he)' }, { value: 'f', label: 'Feminine (she)' }, { value: 'n', label: 'Neuter (it)' }] },
  {
    key: 'case', label: 'Role', kind: 'select', width: 170, options: [
      { value: 'any', label: 'Any role' },
      { value: 'subject', label: 'Subject (I)' },
      { value: 'object', label: 'Object (me)' },
      { value: 'oblique', label: 'After an adposition' },
      { value: 'possessor', label: 'Possessor (my)' },
      { value: 'reflexive', label: 'Reflexive (myself)' }
    ]
  },
  { key: 'form', label: 'Form', kind: 'text', mono: true, width: 140, placeholder: 'a' },
  { key: 'notes', label: 'Notes', kind: 'text' }
];

export function GrammarTab({
  grammar,
  onChange
}: {
  grammar: GrammarSpec;
  onChange: (next: GrammarSpec) => void;
}) {
  const syntax: SyntaxSpec = grammar.syntax ?? SyntaxSchema.parse({});
  const articles = grammar.articles ?? { definite: 'se', indefinite: null, position: 'before_noun' as const };
  const copulas = grammar.moodCopulas ?? { position: 'after_subject' as const, declarative: null, interrogative: 'eb', subjunctive: 'at' };
  const degree = grammar.degree ?? { comparativePrefix: 'tso-', superlativePrefix: 'tsola-' };
  const modifiers = grammar.modifiers ?? { adverbPosition: 'after_verb' as const, adjectivePosition: 'after_noun' as const };
  const npOrder = resolveNounPhraseOrder(grammar);
  const pronouns = grammar.pronouns ?? [];

  const patchSyntax = (changes: Partial<SyntaxSpec>) => onChange({ ...grammar, syntax: { ...syntax, ...changes } });

  const setNpOrder = (order: string[]) => {
    const slots = order as NpSlot[];
    // Keep the two older position settings in step with the explicit order.
    onChange({
      ...grammar,
      syntax: { ...syntax, nounPhraseOrder: slots },
      modifiers: { ...modifiers, adjectivePosition: slots.indexOf('adjective') > slots.indexOf('noun') ? 'after_noun' : 'before_noun' },
      articles: { ...articles, position: slots.indexOf('article') > slots.indexOf('noun') ? 'after_noun' : 'before_noun' }
    });
  };

  const agrees = (feature: string, target: string) =>
    grammar.agreementRules.some(r => r.feature === feature && r.targets.includes(target));
  const toggleAgreement = (feature: string, target: string, on: boolean) => {
    const existing = grammar.agreementRules.find(r => r.feature === feature);
    const targets = new Set(existing?.targets ?? []);
    if (on) targets.add(target); else targets.delete(target);
    const others = grammar.agreementRules.filter(r => r.feature !== feature);
    onChange({
      ...grammar,
      agreementRules: targets.size > 0 ? [...others, { feature, targets: [...targets] }] : others
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <ParametersCard grammar={grammar} onChange={onChange} />
      <div className="cw-form-grid">
        <Card>
          <SectionTitle sub="The order of the main parts of a sentence. Recipients and adposition phrases follow the object unless you give them their own place.">
            Sentence order
          </SectionTitle>
          <OrderList
            items={grammar.wordOrder.map(w => w.toLowerCase())}
            labels={CLAUSE_LABELS}
            available={['verb', 'subject', 'object', 'indirect', 'oblique']}
            optional={['indirect', 'oblique']}
            onChange={wordOrder => onChange({ ...grammar, wordOrder })}
          />
          <div className="cw-field-row" style={{ marginTop: 12 }}>
            <Field label="Adverbs go">
              <SelectInput
                value={modifiers.adverbPosition}
                onChange={v => onChange({ ...grammar, modifiers: { ...modifiers, adverbPosition: v as typeof modifiers.adverbPosition } })}
                options={[
                  { value: 'after_verb', label: 'Right after the verb' },
                  { value: 'before_verb', label: 'Right before the verb' },
                  { value: 'clause_final', label: 'At the end of the clause' }
                ]}
              />
            </Field>
            <Field label="Adpositions (with, in, to) go">
              <SelectInput
                value={syntax.adpositionPosition}
                onChange={v => patchSyntax({ adpositionPosition: v as SyntaxSpec['adpositionPosition'] })}
                options={[
                  { value: 'before_np', label: 'Before the noun phrase (preposition)' },
                  { value: 'after_np', label: 'After the noun phrase (postposition)' }
                ]}
              />
            </Field>
          </div>
          <Switch
            checked={syntax.dropSubjectPronouns}
            onChange={(_, d) => patchSyntax({ dropSubjectPronouns: d.checked })}
            label="Leave out subject pronouns (I, you, they…)"
          />
        </Card>

        <Card>
          <SectionTitle sub="The order of words inside a noun phrase such as “the man's two red dogs”.">
            Noun phrase order
          </SectionTitle>
          <OrderList
            items={npOrder}
            labels={NP_LABELS}
            available={[...npOrder]}
            onChange={setNpOrder}
          />
          <div className="cw-field-row" style={{ marginTop: 12 }}>
            <Field label="Word for “the”" help="Leave empty if there is none.">
              <CommitInput mono value={articles.definite ?? ''} onCommit={t => onChange({ ...grammar, articles: { ...articles, definite: t || null } })} />
            </Field>
            <Field label="Word for “a / an”" help="Leave empty if there is none.">
              <CommitInput mono value={articles.indefinite ?? ''} onCommit={t => onChange({ ...grammar, articles: { ...articles, indefinite: t || null } })} />
            </Field>
            <Field label="Linking word between possessor and possessed" help="Like “of”. Leave empty if there is none.">
              <CommitInput mono value={syntax.possessorLinker ?? ''} onCommit={t => patchSyntax({ possessorLinker: t || null })} />
            </Field>
          </div>
        </Card>
      </div>

      <div className="cw-form-grid">
        <Card>
          <SectionTitle sub="Statements, questions and wishes. The mood word also stands in for English “is / are”.">
            Mood words and questions
          </SectionTitle>
          <div className="cw-field-row">
            <Field label="Statement" help="Empty = nothing.">
              <CommitInput mono value={copulas.declarative ?? ''} onCommit={t => onChange({ ...grammar, moodCopulas: { ...copulas, declarative: t || null } })} />
            </Field>
            <Field label="Question">
              <CommitInput mono value={copulas.interrogative ?? ''} onCommit={t => onChange({ ...grammar, moodCopulas: { ...copulas, interrogative: t || null } })} />
            </Field>
            <Field label="Wish / subjunctive">
              <CommitInput mono value={copulas.subjunctive ?? ''} onCommit={t => onChange({ ...grammar, moodCopulas: { ...copulas, subjunctive: t || null } })} />
            </Field>
          </div>
          <div className="cw-field-row">
            <Field label="The mood word goes">
              <SelectInput
                value={copulas.position}
                onChange={v => onChange({ ...grammar, moodCopulas: { ...copulas, position: v as typeof copulas.position } })}
                options={[
                  { value: 'after_subject', label: 'After the subject' },
                  { value: 'clause_initial', label: 'At the start of the clause' },
                  { value: 'clause_final', label: 'At the end of the clause' }
                ]}
              />
            </Field>
            <Field label="Question words (what, who, where) go">
              <SelectInput
                value={syntax.whPosition}
                onChange={v => patchSyntax({ whPosition: v as SyntaxSpec['whPosition'] })}
                options={[
                  { value: 'fronted', label: 'At the start of the clause' },
                  { value: 'in_situ', label: 'Where the answer would go' },
                  { value: 'clause_final', label: 'At the end of the clause' }
                ]}
              />
            </Field>
          </div>
          <Switch
            checked={syntax.moodParticleInWhQuestions}
            onChange={(_, d) => patchSyntax({ moodParticleInWhQuestions: d.checked })}
            label="Use the question word-marker in what / who / where questions too"
          />
        </Card>

        <Card>
          <SectionTitle sub="Comparison prefixes, and which words copy features from the noun they belong to. Agreement only has an effect once a morphology rule exists for that feature on that kind of word.">
            Comparison and agreement
          </SectionTitle>
          <div className="cw-field-row">
            <Field label="“more …” prefix">
              <CommitInput mono value={degree.comparativePrefix} onCommit={t => onChange({ ...grammar, degree: { ...degree, comparativePrefix: t } })} />
            </Field>
            <Field label="“most …” prefix">
              <CommitInput mono value={degree.superlativePrefix} onCommit={t => onChange({ ...grammar, degree: { ...degree, superlativePrefix: t } })} />
            </Field>
          </div>
          <div className="cw-grid-wrap">
            <table className="cw-grid">
              <thead>
                <tr>
                  <th>Agrees with its noun in</th>
                  {AGREEMENT_TARGETS.map(t => <th key={t} style={{ textAlign: 'center' }}>{t}</th>)}
                </tr>
              </thead>
              <tbody>
                {AGREEMENT_FEATURES.map(f => (
                  <tr key={f.value}>
                    <td style={{ padding: '6px 8px' }}>{f.label}</td>
                    {AGREEMENT_TARGETS.map(t => (
                      <td key={t} style={{ textAlign: 'center' }}>
                        <input type="checkbox" aria-label={`${t} agrees in ${f.label}`} checked={agrees(f.value, t)} onChange={e => toggleAgreement(f.value, t, e.target.checked)} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <Card>
        <SectionTitle sub="Fill in only the forms that differ from the plain lexicon entries. A row with a specific role or gender wins over a row marked “any”. Pronouns not listed here are looked up in the lexicon as before.">
          Pronouns ({pronouns.length})
        </SectionTitle>
        <EditableGrid
          rows={pronouns}
          columns={PRONOUN_COLUMNS}
          onChange={rows => onChange({ ...grammar, pronouns: rows })}
          makeRow={(): PronounForm => ({ person: '1', number: 'sg', gender: 'any', case: 'any', form: '', notes: null })}
          addLabel="Add pronoun form"
          emptyText="Optional. Useful when English uses one word where your language has several (you as subject vs. object, singular vs. plural)."
          rowError={row => (row.form ? null : 'Enter the form.')}
        />
      </Card>
    </div>
  );
}
