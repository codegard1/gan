'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button, Card, Text } from '@fluentui/react-components';
import { CheckmarkRegular, ChevronRightRegular } from '@fluentui/react-icons';
import { encodeFast } from '../core/orthography.js';
import { checkPhonotactics, resolvePhonology } from '../core/phonology.js';
import { getGrammarSpec } from '../core/grammar.js';
import { isSentenceApproved, isWordApproved, nextMilestone, progressStats, wordQueue } from '../core/review.js';
import type { ConlangStore } from '../core/store.js';
import { checkCorpus } from '../engine/corpus-check.js';
import { assessPhenomena, ENGLISH_PHENOMENA } from '../engine/english-phenomena.js';
import { translateSentence } from '../engine/translator.js';
import { SectionTitle, SelectInput } from './forms';
import { OrthoScriptView } from './OrthoScriptView';
import type { CorpusRow, LexiconRow, OrthoRuleRow } from './types';

type SentencePrompt = { key: string; corpusId: number | null; english: string; current: string | null; reason: string };

type Item =
  | { kind: 'word'; key: string; word: LexiconRow }
  | { kind: 'sentence'; key: string; prompt: SentencePrompt };

const GOAL_KEY = 'cw-daily-goal';
const norm = (text: string) => text.toLowerCase().replace(/[?!.,;:]+/g, '').replace(/\s+/g, ' ').trim();
const pct = (part: number, whole: number) => (whole === 0 ? 0 : (part / whole) * 100);
const pctLabel = (part: number, whole: number) => {
  const value = pct(part, whole);
  return `${value > 0 && value < 10 ? value.toFixed(1) : Math.round(value)}%`;
};

function Meter({ part, whole, label }: { part: number; whole: number; label: string }) {
  return (
    <div className="cw-meter" role="img" aria-label={`${label}: ${part} of ${whole}`}>
      <div className="cw-meter-fill" style={{ width: `${Math.min(100, pct(part, whole))}%` }} />
    </div>
  );
}

export function DailyReviewTab({
  lexicon,
  corpus,
  orthoRules,
  store,
  readOnly,
  onApproveWord,
  onApproveSentence
}: {
  lexicon: LexiconRow[];
  corpus: CorpusRow[];
  orthoRules: OrthoRuleRow[];
  store: ConlangStore;
  readOnly: boolean;
  onApproveWord: (word: LexiconRow, phonemic: string) => Promise<boolean>;
  onApproveSentence: (args: { corpusId: number | null; english: string; phonemic: string; gloss: string | null }) => Promise<boolean>;
}) {
  const [goal, setGoal] = useState(10);
  const [bonus, setBonus] = useState(0);
  const [handled, setHandled] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const stored = Number(window.localStorage.getItem(GOAL_KEY));
    if ([5, 10, 20, 50].includes(stored)) setGoal(stored);
  }, []);

  const sentenceGoal = Math.max(1, Math.round(goal / 5));
  const stats = useMemo(() => progressStats(lexicon, corpus, { goal }), [lexicon, corpus, goal]);
  const phonology = useMemo(() => resolvePhonology(getGrammarSpec(store).phonology), [store]);

  /* ---------- overall metrics ---------- */

  const corpusCheck = useMemo(() => checkCorpus(store), [store]);
  const checklist = useMemo(() => assessPhenomena(store), [store]);
  const approvedEnglish = useMemo(() => new Set(corpus.filter(isSentenceApproved).map(c => norm(c.english))), [corpus]);
  const checklistApproved = ENGLISH_PHENOMENA.filter(p => approvedEnglish.has(norm(p.example))).length;
  const milestone = nextMilestone(stats.words.approved, stats.words.total);

  /* ---------- today's queue ---------- */

  const sentencePool: SentencePrompt[] = useMemo(() => {
    const pool: SentencePrompt[] = [];
    for (const c of corpus) {
      if (isSentenceApproved(c)) continue;
      pool.push({ key: `c${c.id}`, corpusId: c.id, english: c.english, current: c.phonemic, reason: c.phonemic ? (c.reviewReason ?? 'Flagged for review') : 'No translation yet' });
    }
    const known = new Set(corpus.map(c => norm(c.english)));
    for (const p of ENGLISH_PHENOMENA) {
      if (known.has(norm(p.example))) continue;
      pool.push({ key: `p${p.id}`, corpusId: null, english: p.example, current: null, reason: p.name });
    }
    return pool;
  }, [corpus]);

  const queue: Item[] = useMemo(() => {
    const sentenceWords = corpus.flatMap(c => norm(c.english).split(' '));
    const exampleWords = ENGLISH_PHENOMENA.flatMap(p => norm(p.example).split(' '));
    const words = wordQueue(lexicon, [...sentenceWords, ...exampleWords]).filter(w => !handled.has(`w${w.id}`));
    const sentences = sentencePool.filter(s => !handled.has(s.key));
    const wordsLeft = Math.max(0, goal + bonus - stats.today.words);
    const sentencesLeft = Math.max(0, sentenceGoal + Math.round(bonus / 5) - stats.today.sentences);
    return [
      ...words.slice(0, wordsLeft).map(word => ({ kind: 'word' as const, key: `w${word.id}`, word })),
      ...sentences.slice(0, sentencesLeft).map(prompt => ({ kind: 'sentence' as const, key: prompt.key, prompt }))
    ];
  }, [lexicon, corpus, sentencePool, handled, goal, bonus, sentenceGoal, stats.today.words, stats.today.sentences]);

  const current = queue[0] ?? null;
  const proposal = useMemo(() => {
    if (!current || current.kind !== 'sentence') return null;
    try {
      const result = translateSentence(current.prompt.english, { mood: 'auto' }, store);
      return { phonemic: result.phonemic, gloss: result.interlinearGloss, unmarked: result.unmarkedFeatures };
    } catch {
      return null;
    }
  }, [current, store]);

  const suggested = !current ? '' : current.kind === 'word' ? current.word.phonemic : current.prompt.current ?? proposal?.phonemic ?? '';
  useEffect(() => {
    setDraft(suggested);
    inputRef.current?.focus();
    inputRef.current?.select();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.key]);

  const todayTarget = goal + sentenceGoal;
  const todayDone = Math.min(stats.today.words, goal) + Math.min(stats.today.sentences, sentenceGoal);
  const goalMet = stats.today.words >= goal && stats.today.sentences >= sentenceGoal;
  const issues = current?.kind === 'word' && phonology.inventory.length > 0 && draft.trim()
    ? draft.trim().split(/\s+/).flatMap(part => checkPhonotactics(part, phonology))
    : [];

  const mark = (key: string) => setHandled(prev => new Set(prev).add(key));

  const approve = async () => {
    if (!current || busy || readOnly) return;
    const value = draft.trim();
    if (!value) return;
    setBusy(true);
    try {
      const ok = current.kind === 'word'
        ? await onApproveWord(current.word, value)
        : await onApproveSentence({
            corpusId: current.prompt.corpusId,
            english: current.prompt.english,
            phonemic: value,
            gloss: proposal && norm(value) === norm(proposal.phonemic) ? proposal.gloss : null
          });
      if (ok) mark(current.key);
    } finally {
      setBusy(false);
    }
  };

  const edited = norm(draft) !== norm(suggested);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Card>
        <SectionTitle sub="How much of the English material has a translation you have personally approved. A generated word counts only once you have confirmed or corrected it.">
          Progress
        </SectionTitle>
        <div className="cw-stat-grid">
          <div className="cw-stat">
            <span className="cw-stat-label">Words approved</span>
            <span className="cw-stat-value">{stats.words.approved.toLocaleString()} <small>of {stats.words.total.toLocaleString()}</small></span>
            <Meter part={stats.words.approved} whole={stats.words.total} label="Words approved" />
            <span className="cw-stat-note">
              {pctLabel(stats.words.approved, stats.words.total)}
              {milestone && ` · ${milestone.remaining} to reach ${milestone.target.toLocaleString()}`}
            </span>
          </div>
          <div className="cw-stat">
            <span className="cw-stat-label">Sentences approved</span>
            <span className="cw-stat-value">{stats.sentences.approved} <small>of {stats.sentences.total} in the corpus</small></span>
            <Meter part={stats.sentences.approved} whole={stats.sentences.total} label="Sentences approved" />
            <span className="cw-stat-note">
              {stats.sentences.flagged > 0 ? `${stats.sentences.flagged} flagged for review · ` : ''}
              {corpusCheck.passed} of {corpusCheck.checked} reproduced by the current rules
            </span>
          </div>
          <div className="cw-stat">
            <span className="cw-stat-label">English constructions</span>
            <span className="cw-stat-value">{checklistApproved} <small>of {ENGLISH_PHENOMENA.length} with an approved example</small></span>
            <Meter part={checklistApproved} whole={ENGLISH_PHENOMENA.length} label="English constructions with an approved example" />
            <span className="cw-stat-note">
              {checklist.filter(r => r.status === 'mapped').length} mapped · {checklist.filter(r => r.status === 'needs_rule').length} need a rule · {checklist.filter(r => r.status === 'unanalysed').length} not recognised
            </span>
          </div>
          <div className="cw-stat">
            <span className="cw-stat-label">Streak</span>
            <span className="cw-stat-value">{stats.streak.current} <small>{stats.streak.current === 1 ? 'day' : 'days'}</small></span>
            <span className="cw-stat-note">
              Best: {stats.streak.best}. A day counts when the daily goal is met.
              {stats.words.approved < stats.words.total && ` At this pace the lexicon takes about ${stats.daysLeft.toLocaleString()} more days.`}
            </span>
          </div>
        </div>

        <details className="cw-pos-breakdown">
          <summary>Words by part of speech</summary>
          <table className="cw-pos-table">
            <tbody>
              {stats.byPos.map(row => (
                <tr key={row.pos}>
                  <th scope="row">{row.pos}</th>
                  <td style={{ width: '55%' }}><Meter part={row.approved} whole={row.total} label={row.pos} /></td>
                  <td className="cw-mono">{row.approved.toLocaleString()} / {row.total.toLocaleString()}</td>
                  <td className="cw-mono">{pctLabel(row.approved, row.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </Card>

      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
          <SectionTitle sub="A short set each day: confirm the form if it is right, or type the right one. Words used in your sentences come first.">
            Today&rsquo;s challenge
          </SectionTitle>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.85rem' }}>
            Daily goal
            <span style={{ width: 190 }}>
              <SelectInput
                value={String(goal)}
                onChange={v => { setGoal(Number(v)); setBonus(0); window.localStorage.setItem(GOAL_KEY, v); }}
                options={[5, 10, 20, 50].map(n => ({ value: String(n), label: `${n} words, ${Math.max(1, Math.round(n / 5))} sentence${n >= 10 ? 's' : ''}` }))}
              />
            </span>
          </label>
        </div>

        <div className="cw-day-progress">
          <Meter part={todayDone} whole={todayTarget} label="Today" />
          <Text size={200} weight="semibold">{todayDone} of {todayTarget} today</Text>
          {goalMet && <Badge appearance="filled" color="success" icon={<CheckmarkRegular />}>Goal met</Badge>}
        </div>

        {readOnly && (
          <Text size={200} style={{ display: 'block', marginTop: 8, color: 'var(--colorPaletteMarigoldForeground1)' }}>
            Sign in to approve items. You can still look through today&rsquo;s set.
          </Text>
        )}

        {current ? (
          <form className="cw-review-card" onSubmit={e => { e.preventDefault(); approve(); }}>
            <div className="cw-review-meta">
              <Badge appearance="tint" color={current.kind === 'word' ? 'brand' : 'important'}>{current.kind === 'word' ? 'Word' : 'Sentence'}</Badge>
              {current.kind === 'word' && <Badge appearance="outline">{current.word.pos}</Badge>}
              {current.kind === 'sentence' && <Text size={200} className="cw-muted">{current.prompt.reason}</Text>}
              <Text size={200} className="cw-muted" style={{ marginLeft: 'auto' }}>{queue.length} left in this set</Text>
            </div>

            <div className="cw-review-english">{current.kind === 'word' ? current.word.gloss : current.prompt.english}</div>

            <label className="cw-review-answer">
              <span>
                {current.kind === 'word'
                  ? 'In your language (generated form shown; replace it if it is wrong)'
                  : current.prompt.current ? 'In your language (current transcription shown)' : 'In your language (the translator’s attempt is shown)'}
              </span>
              <input
                ref={inputRef}
                className="cw-field-input cw-mono cw-review-input"
                value={draft}
                onChange={e => setDraft(e.target.value)}
                aria-label="Form in your language"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
              />
            </label>

            <div className="cw-review-preview">
              <OrthoScriptView script={draft.trim() ? encodeFast(draft.trim(), orthoRules) : ''} rules={orthoRules} size={26} />
              {current.kind === 'sentence' && proposal && (
                <Text size={200} className="cw-muted">
                  Translator: <span className="cw-mono">{proposal.phonemic}</span> ({proposal.gloss})
                </Text>
              )}
              {current.kind === 'sentence' && proposal && proposal.unmarked.length > 0 && (
                <Text size={200} style={{ color: 'var(--colorPaletteMarigoldForeground1)' }}>
                  The translator left out {proposal.unmarked.join('; ').replace(/_/g, ' ')} because no rule covers it yet. Add it by hand if the sentence needs it.
                </Text>
              )}
              {issues.map((issue, i) => (
                <Text key={i} size={200} style={{ color: 'var(--colorPaletteMarigoldForeground1)' }}>{issue.message}</Text>
              ))}
              {current.kind === 'sentence' && edited && proposal && norm(draft) !== norm(proposal.phonemic) && (
                <Text size={200} className="cw-muted">
                  Your version differs from what the rules produce. It is saved as the reference, and the Corpus check will show the difference until a rule accounts for it.
                </Text>
              )}
            </div>

            <div className="cw-review-actions">
              <Button type="submit" appearance="primary" icon={<CheckmarkRegular />} disabled={readOnly || busy || !draft.trim()}>
                {edited ? 'Save my version' : 'Approve'}
              </Button>
              <Button type="button" icon={<ChevronRightRegular />} iconPosition="after" disabled={busy} onClick={() => mark(current.key)}>Skip for now</Button>
              <Text size={100} className="cw-muted">Enter approves</Text>
            </div>
          </form>
        ) : (
          <div className="cw-review-done">
            <Text size={400} weight="semibold" style={{ display: 'block' }}>
              {goalMet ? 'Today’s challenge is complete.' : 'Nothing left in this set.'}
            </Text>
            <Text size={200} className="cw-muted" style={{ display: 'block', margin: '4px 0 10px' }}>
              {stats.words.approved >= stats.words.total
                ? 'Every word in the lexicon is approved.'
                : `${(stats.words.total - stats.words.approved).toLocaleString()} words are still waiting.`}
            </Text>
            <Button appearance="primary" onClick={() => { setBonus(b => b + goal); setHandled(new Set()); }}>Another round</Button>
          </div>
        )}
      </Card>
    </div>
  );
}
