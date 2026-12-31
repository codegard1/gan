'use client';

import React, { useMemo, useState, useEffect } from 'react';
import {
  Badge,
  Button,
  Card,
  Dropdown,
  Input,
  Option,
  Text,
  Tooltip
} from '@fluentui/react-components';
import { PlayRegular } from '@fluentui/react-icons';
import { generateForm } from '../core/cypher.js';
import { decode, encode } from '../core/orthography.js';
import type { ConlangStore } from '../core/store.js';
import { translateSentence } from '../engine/translator.js';
import { OrthoScriptView } from './OrthoScriptView';
import type { OrthoRuleRow } from './types';

const PRESETS = [
  { label: 'I want the red ball', text: 'I want the red ball', mood: 'auto' },
  { label: 'Do you want the red ball?', text: 'Do you want the red ball?', mood: 'auto' },
  { label: 'Subjunctive: I want the red ball', text: 'I want the red ball', mood: 'subjunctive' },
  { label: 'I wanted the red balls', text: 'I wanted the red balls', mood: 'auto' },
  { label: 'I quickly see the redder moon', text: 'I quickly see the redder moon', mood: 'auto' },
  { label: 'You help the most special friend', text: 'You help the most special friend', mood: 'auto' },
  { label: "Don't you want to see the sun?", text: "Don't you want to see the sun?", mood: 'auto' },
  { label: 'I am walking with the dog', text: 'I am walking with the dog', mood: 'auto' }
];

function roleClass(role: string): string {
  const allowed = new Set(['verb', 'adverb', 'pronoun', 'copula', 'article', 'noun', 'adjective', 'preposition', 'conjunction', 'auxiliary', 'degree', 'particle']);
  return `cw-role-${allowed.has(role) ? role : 'other'}`;
}

export function LiveTranslatorTab({
  orthoRules,
  store,
  request
}: {
  orthoRules: OrthoRuleRow[];
  store: ConlangStore;
  /** A sentence sent from another tab. A new object each time, so the same sentence can be sent twice. */
  request?: { text: string } | null;
}) {
  const [text, setText] = useState('Do you want the red ball?');
  useEffect(() => {
    if (request?.text) setText(request.text);
  }, [request]);
  const [mood, setMood] = useState<'auto' | 'declarative' | 'interrogative' | 'subjunctive'>('auto');
  const [hoverTokenId, setHoverTokenId] = useState<string | null>(null);

  // Ortho & Cypher playgrounds
  const [encIn, setEncIn] = useState('suna');
  const [encOut, setEncOut] = useState<{ script: string; warnings: string[] } | null>(null);
  const [decIn, setDecIn] = useState('sυnα');
  const [decOut, setDecOut] = useState<{ candidates: string[]; ambiguous: boolean } | null>(null);
  const [cyphIn, setCyphIn] = useState('walking');
  const [cyphOut, setCyphOut] = useState<string>('');

  const { result, error } = useMemo(() => {
    try {
      return {
        result: translateSentence(text, { mood }, store),
        error: null as string | null
      };
    } catch (err) {
      return {
        result: null,
        error: (err as Error).message
      };
    }
  }, [text, mood, store]);

  const tokenProps = (id: string) => ({
    onMouseEnter: () => setHoverTokenId(id),
    onMouseLeave: () => setHoverTokenId(null),
    className: hoverTokenId
      ? hoverTokenId === id
        ? 'cw-highlighted'
        : 'cw-dimmed'
      : ''
  });

  const metrics = result?.metrics;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Card>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
          <div style={{ flex: '3 1 280px', display: 'flex', flexDirection: 'column', gap: 4 }}>
            <Text weight="semibold" size={200}>English Sentence (Live Multi-Layer Trace)</Text>
            <Input
              size="large"
              value={text}
              onChange={(_, data) => setText(data.value)}
              placeholder="Type an English sentence..."
            />
          </div>
          <div style={{ flex: '0 0 185px', display: 'flex', flexDirection: 'column', gap: 4 }}>
            <Text weight="semibold" size={200}>Mood</Text>
            <Dropdown
              value={
                mood === 'auto' ? 'Auto-detect' :
                  mood === 'declarative' ? 'Declarative (∅)' :
                    mood === 'interrogative' ? 'Interrogative (eb)' : 'Subjunctive (at)'
              }
              onOptionSelect={(_, data) => setMood((data.optionValue ?? 'auto') as typeof mood)}
            >
              <Option value="auto">Auto-detect</Option>
              <Option value="declarative">Declarative (∅)</Option>
              <Option value="interrogative">Interrogative (eb)</Option>
              <Option value="subjunctive">Subjunctive (at)</Option>
            </Dropdown>
          </div>
          <Button appearance="primary" size="large" icon={<PlayRegular />} onClick={() => setText(t => t)}>
            Live
          </Button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10, alignItems: 'center' }}>
          <Text size={200} weight="semibold" style={{ opacity: 0.7 }}>Examples:</Text>
          {PRESETS.map((p, idx) => (
            <Button
              key={idx}
              size="small"
              shape="circular"
              appearance="subtle"
              onClick={() => { setText(p.text); setMood(p.mood as typeof mood); }}
              style={{ border: '1px solid var(--colorNeutralStroke2)' }}
            >
              {p.label}
            </Button>
          ))}
        </div>

        {error && (
          <div style={{ marginTop: 10, color: 'var(--colorPaletteRedForeground1)', fontSize: '0.86rem' }}>
            {error}
          </div>
        )}

        {/* Headline Output */}
        <div className="cw-headline-grid" style={{ marginTop: 14 }}>
          <div className="cw-headline-box">
            <div className="cw-headline-label">Gan Surface</div>
            <div className="cw-headline-val">{result?.surface || '—'}</div>
          </div>
          <div className="cw-headline-box">
            <div className="cw-headline-label">Orthography Glyphs / Script</div>
            <div className="cw-headline-val cw-mono">
              <OrthoScriptView script={result?.script} rules={orthoRules} size={22} showLiteralHint />
            </div>
          </div>
          <div className="cw-headline-box">
            <div className="cw-headline-label">Interlinear Gloss</div>
            <div className="cw-headline-val cw-gloss">{result?.interlinearGloss || '—'}</div>
          </div>
        </div>

        {result && (result.ipa || result.unmarkedFeatures.length > 0 || result.ruleErrors.length > 0 || result.phraseSteps.length > 0) && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10 }}>
            {result.ipa && (
              <Text size={300}>
                <span className="cw-headline-label" style={{ display: 'inline', marginRight: 8 }}>IPA</span>
                <span className="cw-mono">/{result.ipa}/</span>
              </Text>
            )}
            {result.phraseSteps.map((s, i) => (
              <Text key={i} size={200}>
                Across words, sound rule <strong>{s.rule.name || s.ruleIndex + 1}</strong>: <span className="cw-mono">{s.before} → {s.after}</span>
              </Text>
            ))}
            {result.unmarkedFeatures.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                <Tooltip content="English expressed these, but no Word forms rule says how your language does. They were left out. Add a rule under Word forms when you are ready." relationship="description">
                  <Text size={200} weight="semibold">Not yet covered:</Text>
                </Tooltip>
                {result.unmarkedFeatures.map(f => <span key={f} className="cw-chip cw-chip-warn">{f.replace(/_/g, ' ')}</span>)}
              </div>
            )}
            {result.ruleErrors.map((e, i) => (
              <Text key={i} size={200} style={{ color: 'var(--colorPaletteRedForeground1)' }}>{e}</Text>
            ))}
          </div>
        )}

        {/* Translation Method Provenance Meter */}
        {metrics && (
          <div className="cw-provenance-card" style={{ marginTop: 14 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <Text weight="semibold" size={200}>
                Translation Method Coverage ({metrics.nonCypherPct}% rule/lexicon authored vs {metrics.cypherPct}% cypher fallback)
              </Text>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                <Badge appearance="tint" color="success">Manual: {metrics.manualPct}% ({metrics.manualUnits})</Badge>
                <Badge appearance="tint" color="informative">Grammar: {metrics.grammarPct}% ({metrics.grammarUnits})</Badge>
                <Badge appearance="tint" color="brand">Pattern: {metrics.patternPct}% ({metrics.patternUnits})</Badge>
                <Badge appearance="tint" color="warning">Cypher: {metrics.cypherPct}% ({metrics.cypherUnits})</Badge>
                {metrics.backfilledWords > 0 && (
                  <Badge appearance="outline" color="warning">Backfilled: {metrics.backfilledWords}</Badge>
                )}
                {metrics.oovWords > 0 && (
                  <Badge appearance="outline" color="danger">OOV: {metrics.oovWords}</Badge>
                )}
              </div>
            </div>
            <div className="cw-stacked-bar" role="img" aria-label="Translation provenance bar">
              {metrics.manualUnits > 0 && (
                <Tooltip content={`Manual lexicon: ${metrics.manualPct}%`} relationship="label">
                  <div className="cw-bar-manual" style={{ flex: metrics.manualUnits }} />
                </Tooltip>
              )}
              {metrics.grammarUnits > 0 && (
                <Tooltip content={`Grammar rules: ${metrics.grammarPct}%`} relationship="label">
                  <div className="cw-bar-grammar" style={{ flex: metrics.grammarUnits }} />
                </Tooltip>
              )}
              {metrics.patternUnits > 0 && (
                <Tooltip content={`Morphological pattern rules: ${metrics.patternPct}%`} relationship="label">
                  <div className="cw-bar-pattern" style={{ flex: metrics.patternUnits }} />
                </Tooltip>
              )}
              {metrics.cypherUnits > 0 && (
                <Tooltip content={`Cypher fallback: ${metrics.cypherPct}%`} relationship="label">
                  <div className="cw-bar-cypher" style={{ flex: metrics.cypherUnits }} />
                </Tooltip>
              )}
            </div>
          </div>
        )}

        {/* Color Legend */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 12 }}>
          <span className="cw-legend-pill cw-role-verb">VERB</span>
          <span className="cw-legend-pill cw-role-adverb">ADVERB</span>
          <span className="cw-legend-pill cw-role-pronoun">PRONOUN</span>
          <span className="cw-legend-pill cw-role-copula">COPULA</span>
          <span className="cw-legend-pill cw-role-article">ARTICLE</span>
          <span className="cw-legend-pill cw-role-noun">NOUN</span>
          <span className="cw-legend-pill cw-role-adjective">ADJECTIVE / DEG</span>
          <span className="cw-legend-pill cw-role-preposition">PREP</span>
          <span className="cw-legend-pill cw-role-conjunction">CONJ</span>
          <span className="cw-legend-pill cw-role-particle">PARTICLE</span>
          <span className="cw-legend-pill cw-role-auxiliary">STRIPPED AUX</span>
        </div>
        <Text size={100} style={{ opacity: 0.7, marginTop: 4, display: 'block' }}>
          Hover any token chip to highlight that constituent across all 5 rule layers.
        </Text>

        {/* 5 Layers */}
        {result && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 12 }}>
            {/* Layer 1 */}
            <div className="cw-layer-card">
              <div className="cw-layer-head">
                <div className="cw-layer-title"><span className="cw-layer-num">1</span> Input Parse & Mood Detection</div>
                <Badge
                  appearance="tint"
                  color={result.mood === 'interrogative' ? 'warning' : result.mood === 'subjunctive' ? 'danger' : 'success'}
                >
                  Mood: {result.mood.toUpperCase()} — {result.moodReason}
                </Badge>
              </div>
              <div className="cw-layer-body">
                <div className="cw-token-stream">
                  {result.layer1.tokens.map((t: any) => {
                    const tp = tokenProps(t.id);
                    const tag = t.lexiconIsOverride ? 'manual' : t.lexiconNotes === 'backfilled' ? 'backfill' : t.lexiconHit ? 'lex' : 'oov';
                    return (
                      <div
                        key={t.id}
                        className={`cw-tok ${roleClass(t.pos)} ${tp.className}`}
                        onMouseEnter={tp.onMouseEnter}
                        onMouseLeave={tp.onMouseLeave}
                        title={t.lexiconHit ? `Lexicon (${t.lexiconPos}, ${tag})` : `Inferred POS: ${t.pos}`}
                      >
                        <span className="cw-tok-word">{t.raw}</span>
                        <span className="cw-tok-meta">{t.pos} · {tag}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Layer 2 */}
            <div className="cw-layer-card">
              <div className="cw-layer-head">
                <div className="cw-layer-title"><span className="cw-layer-num">2</span> English Analysis: Helper Words, Endings & Degree</div>
                <Text size={100} style={{ opacity: 0.75 }}>{result.layer2.events.length} rewrite(s)</Text>
              </div>
              <div className="cw-layer-body">
                {result.layer2.events.length > 0 ? (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                    {result.layer2.events.map((ev: any, i: number) => (
                      <Tooltip key={i} content={ev.description} relationship="description">
                        <span className="cw-rewrite-pill">
                          <code>{ev.before}</code>
                          <span>⇒</span>
                          <code>{ev.after}</code>
                          <span style={{ opacity: 0.7, fontSize: '0.72rem' }}>({ev.rule})</span>
                        </span>
                      </Tooltip>
                    ))}
                  </div>
                ) : (
                  <Text size={200} style={{ opacity: 0.65, display: 'block', marginBottom: 6 }}>No morphological rewrites triggered.</Text>
                )}
                <div className="cw-token-stream">
                  {result.layer2.tokens.map((t: any) => {
                    const tp = tokenProps(t.id);
                    return (
                      <div
                        key={t.id}
                        className={`cw-tok ${roleClass(t.pos)} ${tp.className}`}
                        onMouseEnter={tp.onMouseEnter}
                        onMouseLeave={tp.onMouseLeave}
                      >
                        <span className="cw-tok-word">{t.degreePrefix ? `${t.degreePrefix}${t.raw}` : t.raw}</span>
                        <span className="cw-tok-meta">{t.degree ?? t.pos}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Layer 3 */}
            <div className="cw-layer-card">
              <div className="cw-layer-head">
                <div className="cw-layer-title"><span className="cw-layer-num">3</span> Syntactic Reordering</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {result.layer3.activeRules.map((r: string, i: number) => (
                    <Badge key={i} size="small" appearance="tint" color="brand">{r}</Badge>
                  ))}
                </div>
              </div>
              <div className="cw-layer-body">
                <div className="cw-token-stream">
                  {result.layer3.tokens.map((t: any) => {
                    const tp = tokenProps(t.id);
                    const word = t.pos === 'article' || t.pos === 'copula'
                      ? t.lookupGloss
                      : t.degreePrefix ? `${t.degreePrefix}${t.raw}` : t.raw;
                    return (
                      <div
                        key={`${t.id}-${t.slot}`}
                        className={`cw-tok ${roleClass(t.pos)} ${tp.className}`}
                        onMouseEnter={tp.onMouseEnter}
                        onMouseLeave={tp.onMouseLeave}
                        title={t.ruleNote || t.slot}
                      >
                        <span className="cw-tok-word">{word}</span>
                        <span className="cw-tok-meta">{t.slot || t.pos}</span>
                        {t.ruleNote && <span className="cw-tok-sub">{t.ruleNote}</span>}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Layer 4 */}
            <div className="cw-layer-card">
              <div className="cw-layer-head">
                <div className="cw-layer-title"><span className="cw-layer-num">4</span> Lexicon, Word Forms & Sound Rules</div>
                <Text size={100} style={{ opacity: 0.75 }}>Yellow = char_map · Pink = affix/degree · Blue = sound_change</Text>
              </div>
              <div className="cw-layer-body">
                <div className="cw-word-trace-grid">
                  {result.layer4.tokens.map((tok: any, i: number) => {
                    const tp = tokenProps(tok.tokenId);
                    const srcColor = tok.source === 'manual' ? 'success'
                      : tok.source === 'grammar' ? 'informative'
                        : tok.source === 'pattern' ? 'brand'
                          : 'warning';
                    return (
                      <div
                        key={`${tok.tokenId}-${i}`}
                        className={`cw-word-trace-card ${tp.className}`}
                        onMouseEnter={tp.onMouseEnter}
                        onMouseLeave={tp.onMouseLeave}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                          <span className={`cw-legend-pill ${roleClass(tok.role)}`}>{tok.slot}</span>
                          <div style={{ display: 'flex', gap: 4 }}>
                            {tok.isBackfilled && <Badge size="small" appearance="outline" color="warning">backfilled</Badge>}
                            <Badge size="small" appearance="tint" color={srcColor}>{tok.source}</Badge>
                          </div>
                        </div>

                        {tok.cypherTrace && tok.cypherTrace.tiers.length > 0 ? (
                          <div>
                            <div className="cw-mono" style={{ fontSize: '0.75rem', opacity: 0.75, marginBottom: 4 }}>
                              {tok.baseInput} → {tok.phonemic}
                            </div>
                            {tok.cypherTrace.tiers.map((tier: any, tierIdx: number) => (
                              <div key={tierIdx} style={{ marginTop: tierIdx > 0 ? 4 : 0 }}>
                                {tok.cypherTrace.tiers.length > 1 && (
                                  <div style={{ fontSize: '0.68rem', opacity: 0.7 }}>
                                    Tier p{tier.priority}: {tier.input} → {tier.output}
                                  </div>
                                )}
                                <div className="cw-span-strip">
                                  {tierIdx === 0 && tok.degreePrefix && (
                                    <span className="cw-cspan cw-cspan-affix">
                                      <span>{tok.degreePrefix}</span>
                                      <span className="cw-cspan-rule">deg</span>
                                    </span>
                                  )}
                                  {tier.spans.map((s: any, si: number) => {
                                    if (!s.rule) {
                                      return <span key={si} className="cw-cspan cw-cspan-pass"><span>{s.inputText}</span></span>;
                                    }
                                    const cls = s.rule.ruleType === 'prefix' || s.rule.ruleType === 'suffix'
                                      ? 'cw-cspan-affix'
                                      : 'cw-cspan-match';
                                    const lbl = s.rule.ruleType === 'suffix' ? `suf→${s.outputText}`
                                      : s.rule.ruleType === 'prefix' ? `pre→${s.outputText}`
                                        : `→${s.outputText}`;
                                    return (
                                      <span key={si} className={`cw-cspan ${cls}`} title={`${s.inputText} → ${s.outputText}`}>
                                        <span>{s.inputText}</span>
                                        <span className="cw-cspan-rule">{lbl}</span>
                                      </span>
                                    );
                                  })}
                                </div>
                                {tier.soundChanges.map((sc: any, sci: number) => (
                                  <div key={sci} className="cw-span-strip" style={{ marginTop: 4 }}>
                                    {sc.spans.map((s: any, si: number) => s.rule ? (
                                      <span key={si} className="cw-cspan cw-cspan-regex">
                                        <span>{s.inputText}</span>
                                        <span className="cw-cspan-rule">/{sc.rule.pattern}/→{s.outputText}</span>
                                      </span>
                                    ) : (
                                      <span key={si} className="cw-cspan cw-cspan-pass"><span>{s.inputText}</span></span>
                                    ))}
                                  </div>
                                ))}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div>
                            <div className="cw-mono" style={{ fontWeight: 700, fontSize: '0.94rem' }}>
                              {tok.displayGloss} → {tok.phonemic}
                            </div>
                            {(tok.degreePrefix || tok.affixSuffix) && !(tok.morphemes && tok.morphemes.length > 1) && (
                              <div className="cw-span-strip" style={{ marginTop: 4 }}>
                                {tok.degreePrefix && (
                                  <span className="cw-cspan cw-cspan-affix">
                                    <span>{tok.degreePrefix}</span>
                                    <span className="cw-cspan-rule">degree</span>
                                  </span>
                                )}
                                <span className="cw-cspan cw-cspan-pass">
                                  <span>{tok.basePhonemic}</span>
                                  <span className="cw-cspan-rule">lexicon</span>
                                </span>
                                {tok.affixSuffix && (
                                  <span className="cw-cspan cw-cspan-affix">
                                    <span>{tok.affixSuffix}</span>
                                    <span className="cw-cspan-rule">suffix</span>
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {tok.morphemes && tok.morphemes.length > 1 && (
                          <div className="cw-span-strip" style={{ marginTop: 4 }}>
                            {tok.morphemes.map((m: any, mi: number) => (
                              <span key={mi} className={`cw-cspan ${m.kind === 'stem' ? 'cw-morph-stem' : 'cw-cspan-affix'}`}>
                                <span>{m.text}</span>
                                <span className="cw-cspan-rule">{m.kind === 'stem' ? 'stem' : m.label}</span>
                              </span>
                            ))}
                          </div>
                        )}
                        {tok.soundSteps && tok.soundSteps.map((s: any, si: number) => (
                          <div key={si} style={{ fontSize: '0.72rem', marginTop: 3 }}>
                            sound rule <strong>{s.rule.name || s.ruleIndex + 1}</strong>: <span className="cw-mono">{s.before} → {s.after}</span>
                          </div>
                        ))}
                        {tok.featureOutcomes && tok.featureOutcomes.length > 0 && (
                          <ul className="cw-outcome-list">
                            {tok.featureOutcomes.map((o: any, oi: number) => (
                              <li key={oi} className={o.status === 'rule' ? 'cw-outcome-rule' : o.status === 'lexical' ? 'cw-outcome-lexical' : 'cw-outcome-unmarked'}>
                                {o.description}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Layer 5 */}
            <div className="cw-layer-card">
              <div className="cw-layer-head">
                <div className="cw-layer-title"><span className="cw-layer-num">5</span> Orthography Character & Image-Glyph Trace</div>
                <Text size={100} style={{ opacity: 0.75 }}>Green = ortho_rules match (renders glyph image when assigned)</Text>
              </div>
              <div className="cw-layer-body">
                <div className="cw-span-strip">
                  {result.layer5.spans.map((s: any, idx: number) => {
                    if (!s.rule) {
                      return (
                        <span key={idx} className="cw-cspan cw-cspan-pass">
                          <span>{s.phonemicText === ' ' ? '␣' : s.phonemicText}</span>
                        </span>
                      );
                    }
                    return (
                      <span key={idx} className="cw-cspan cw-cspan-ortho" title={`${s.phonemicText} → ${s.scriptText}`}>
                        <span>{s.phonemicText}</span>
                        <span className="cw-cspan-rule">
                          {s.rule.glyphUrl ? (
                            <img src={s.rule.glyphUrl} alt={s.scriptText} width={14} height={14} className="cw-glyph-img" style={{ verticalAlign: 'middle' }} />
                          ) : `→${s.scriptText}`}
                        </span>
                      </span>
                    );
                  })}
                </div>
                {result.layer5.warnings.length > 0 && (
                  <Text size={200} style={{ color: 'var(--colorPaletteMarigoldForeground1)', marginTop: 6, display: 'block' }}>
                    {result.layer5.warnings.join(' ')}
                  </Text>
                )}
              </div>
            </div>
          </div>
        )}
      </Card>

      {/* Encode/Decode & Cypher Preview */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
        <Card>
          <Text weight="semibold" size={400} style={{ display: 'block', marginBottom: 10 }}>Orthography Encode / Decode</Text>
          <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
            <Input value={encIn} onChange={(_, d) => setEncIn(d.value)} placeholder="Phonemic text" style={{ flex: 1 }} />
            <Button appearance="primary" onClick={() => setEncOut(encode(encIn, store))}>Encode</Button>
          </div>
          {encOut && (
            <div className="cw-output-box">
              <OrthoScriptView script={encOut.script} rules={orthoRules} size={22} showLiteralHint />
              {encOut.warnings.length > 0 && <div style={{ fontSize: '0.76rem', color: 'var(--colorPaletteMarigoldForeground1)' }}>{encOut.warnings.join(' ')}</div>}
            </div>
          )}

          <div style={{ display: 'flex', gap: 8, marginTop: 12, marginBottom: 8 }}>
            <Input value={decIn} onChange={(_, d) => setDecIn(d.value)} placeholder="Script text" style={{ flex: 1 }} />
            <Button onClick={() => setDecOut(decode(decIn, store))}>Decode</Button>
          </div>
          {decOut && (
            <div className="cw-output-box">
              {JSON.stringify(decOut)}
            </div>
          )}
        </Card>

        <Card>
          <Text weight="semibold" size={400} style={{ display: 'block', marginBottom: 10 }}>Cypher Generator Preview</Text>
          <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
            <Input value={cyphIn} onChange={(_, d) => setCyphIn(d.value)} placeholder="walking" style={{ flex: 1 }} />
            <Button onClick={() => setCyphOut(generateForm(cyphIn, undefined, store))}>Generate</Button>
          </div>
          <div className="cw-output-box cw-mono">{cyphOut || '—'}</div>
        </Card>
      </div>
    </div>
  );
}
