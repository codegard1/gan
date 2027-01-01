'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Dropdown,
  Input,
  Option,
  Tab,
  TabList,
  Text,
  Title3,
  Toast,
  ToastTitle,
  Toaster,
  useId,
  useToastController
} from '@fluentui/react-components';
import {
  AddRegular,
  ArrowDownloadRegular,
  ArrowSyncRegular,
  CodeRegular,
  DeleteRegular,
  EditRegular,
  PersonRegular,
  SaveRegular,
  SignOutRegular,
  WeatherMoonRegular,
  WeatherSunnyRegular
} from '@fluentui/react-icons';
import { evaluateCorpusEntry } from '../core/corpus.js';
import { isFeatureAnalysisOn } from '../core/grammar.js';
import { checkLexiconConsistency } from '../core/orthography.js';
import { createStore } from '../core/store.js';
import { useAppContext } from './FluentProviders';
import { JsonMonacoEditor } from './JsonMonacoEditor';
import { CorpusCheckCard } from './CorpusCheckCard';
import { DailyReviewTab } from './DailyReviewTab';
import { EnglishChecklistTab } from './EnglishChecklistTab';
import { GlyphStudio, type GlyphSaveArgs } from './GlyphStudio';
import { GrammarTab } from './GrammarTab';
import { LiveTranslatorTab } from './LiveTranslatorTab';
import { MorphologyTab } from './MorphologyTab';
import { PhonologyTab } from './PhonologyTab';
import { OrthoScriptView } from './OrthoScriptView';
import { SortableFilterableTable, type ColumnDef, type FacetFilter } from './SortableFilterableTable';
import {
  BUILTIN_GLYPHS,
  type ApiMeta,
  type BootstrapPayload,
  type CorpusRow,
  type CypherRuleRow,
  type GrammarSpecData,
  type JsonDomain,
  type LexiconRow,
  type OrthoRuleRow
} from './types';

type TabKey = 'translator' | 'review' | 'checklist' | 'lexicon' | 'phonology' | 'ortho' | 'glyphs' | 'morphology' | 'grammar' | 'cypher' | 'corpus' | 'studio';

const DOMAIN_FILENAMES: Record<JsonDomain, string> = {
  lexicon: 'lexicon.seed.json',
  orthoRules: 'ortho_rules.seed.json',
  cypherRules: 'cypher_rules.seed.json',
  grammar: 'grammar.seed.json',
  corpus: 'corpus.seed.json'
};

export function WorkbenchApp() {
  const toasterId = useId('toaster');
  const { dispatchToast } = useToastController(toasterId);
  const { themeMode, toggleTheme, netlifyUser, netlifyReady, openNetlifyLogin, logoutNetlify, getNetlifyJwt } = useAppContext();

  const [tab, setTab] = useState<TabKey>('translator');
  const [meta, setMeta] = useState<ApiMeta | null>(null);
  const [lexicon, setLexicon] = useState<LexiconRow[]>([]);
  const [orthoRules, setOrthoRules] = useState<OrthoRuleRow[]>([]);
  const [cypherRules, setCypherRules] = useState<CypherRuleRow[]>([]);
  const [grammar, setGrammar] = useState<GrammarSpecData>({
    wordOrder: ['verb', 'subject', 'object'],
    affixSlots: ['prefix', 'stem', 'suffix'],
    agreementRules: [],
    modifiers: { adverbPosition: 'after_verb', adjectivePosition: 'after_noun' },
    articles: { definite: 'se', indefinite: null, position: 'before_noun' },
    moodCopulas: { position: 'after_subject', declarative: null, interrogative: 'eb', subjunctive: 'at' },
    degree: { comparativePrefix: 'tso-', superlativePrefix: 'tsola-' }
  });
  const [corpus, setCorpus] = useState<CorpusRow[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);

  // JSON Studio state
  const [studioDomain, setStudioDomain] = useState<JsonDomain>('grammar');
  const [studioText, setStudioText] = useState('{}');
  const [grammarJson, setGrammarJson] = useState('{}');
  const [grammarDirty, setGrammarDirty] = useState(false);
  const [translatorRequest, setTranslatorRequest] = useState<{ text: string } | null>(null);
  const grammarDirtyRef = useRef(false);

  // Forms state
  const glyphFileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [lexEditId, setLexEditId] = useState<number | null>(null);
  const [lexForm, setLexForm] = useState({ gloss: '', phonemic: '', scriptForm: '', pos: 'noun', notes: '', source: 'manual', isOverride: true });

  const [orthoEditId, setOrthoEditId] = useState<number | null>(null);
  const [orthoForm, setOrthoForm] = useState({ phonemicSeq: '', scriptSeq: '', contextLeft: '', contextRight: '', priority: 100, direction: 'both' as 'both' | 'encode' | 'decode', glyphUrl: '' });

  const [cypherEditId, setCypherEditId] = useState<number | null>(null);
  const [cypherForm, setCypherForm] = useState({ ruleType: 'char_map' as CypherRuleRow['ruleType'], pattern: '', replacement: '', priority: 100, enabled: true, notes: '' });

  const [corpusEditId, setCorpusEditId] = useState<number | null>(null);
  const [corpusForm, setCorpusForm] = useState({ english: '', phonemic: '', rawScript: '', interlinearGloss: '', needsReview: false, reviewReason: '' });

  const notify = useCallback((message: string, intent: 'success' | 'error' | 'warning' = 'success') => {
    dispatchToast(<Toast><ToastTitle>{message}</ToastTitle></Toast>, { intent });
  }, [dispatchToast]);

  const apiFetch = useCallback(async <T = any>(path: string, init: RequestInit = {}): Promise<T> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(init.headers as Record<string, string> | undefined)
    };
    const jwt = await getNetlifyJwt();
    if (jwt) headers['Authorization'] = `Bearer ${jwt}`;

    const res = await fetch(path, { ...init, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data as T;
  }, [getNetlifyJwt]);

  const getDomainJson = useCallback((domain: JsonDomain, state?: {
    lexicon?: LexiconRow[];
    orthoRules?: OrthoRuleRow[];
    cypherRules?: CypherRuleRow[];
    grammar?: GrammarSpecData;
    corpus?: CorpusRow[];
  }) => {
    const lex = state?.lexicon ?? lexicon;
    const ort = state?.orthoRules ?? orthoRules;
    const cyp = state?.cypherRules ?? cypherRules;
    const gra = state?.grammar ?? grammar;
    const cor = state?.corpus ?? corpus;

    if (domain === 'grammar') return JSON.stringify(gra, null, 2);
    if (domain === 'lexicon') {
      return JSON.stringify(lex.map(e => ({
        gloss: e.gloss,
        phonemic: e.phonemic,
        ...(e.scriptForm ? { scriptForm: e.scriptForm } : {}),
        pos: e.pos,
        ...(e.isOverride === false ? { isOverride: false } : {}),
        ...(e.source !== 'manual' ? { source: e.source } : {}),
        ...(e.notes ? { notes: e.notes } : {})
      })), null, 2);
    }
    if (domain === 'orthoRules') {
      return JSON.stringify(ort.map(r => ({
        phonemicSeq: r.phonemicSeq,
        scriptSeq: r.scriptSeq,
        ...(r.contextLeft ? { contextLeft: r.contextLeft } : {}),
        ...(r.contextRight ? { contextRight: r.contextRight } : {}),
        priority: r.priority,
        direction: r.direction,
        ...(r.glyphUrl ? { glyphUrl: r.glyphUrl } : {})
      })), null, 2);
    }
    if (domain === 'cypherRules') {
      return JSON.stringify(cyp.map(r => ({
        ruleType: r.ruleType,
        pattern: r.pattern,
        replacement: r.replacement,
        priority: r.priority,
        ...(r.enabled === false ? { enabled: false } : {}),
        ...(r.notes ? { notes: r.notes } : {})
      })), null, 2);
    }
    return JSON.stringify(cor.map(c => ({
      english: c.english,
      ...(c.phonemic ? { phonemic: c.phonemic } : {}),
      ...(c.rawScript ? { rawScript: c.rawScript } : {}),
      ...(c.interlinearGloss ? { interlinearGloss: c.interlinearGloss } : {}),
      ...(c.needsReview ? { needsReview: true } : {}),
      ...(c.reviewReason ? { reviewReason: c.reviewReason } : {})
    })), null, 2);
  }, [lexicon, orthoRules, cypherRules, grammar, corpus]);

  const refreshAll = useCallback(async (options: { discardGrammarEdits?: boolean } = {}) => {
    try {
      const boot = await apiFetch<BootstrapPayload>('/api/bootstrap');
      setMeta(boot.meta);
      setLexicon(boot.lexicon);
      setOrthoRules(boot.orthoRules);
      setCypherRules(boot.cypherRules);
      // Unsaved edits in the language forms survive a refresh triggered by saving something else.
      if (!grammarDirtyRef.current || options.discardGrammarEdits) {
        setGrammar(boot.grammar);
        setGrammarJson(JSON.stringify(boot.grammar, null, 2));
        grammarDirtyRef.current = false;
        setGrammarDirty(false);
      }
      setCorpus(boot.corpus);
      setRefreshKey(k => k + 1);
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  }, [apiFetch, notify]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll, netlifyUser?.email]);

  useEffect(() => {
    setStudioText(getDomainJson(studioDomain));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studioDomain, refreshKey]);

  const clientStore = useMemo(
    () => createStore({
      lexicon,
      orthoRules,
      cypherRules,
      grammar,
      grammarUpdatedAt: null,
      corpus
    }),
    [lexicon, orthoRules, cypherRules, grammar, corpus]
  );

  const checks = useMemo(
    () => (tab === 'studio' ? checkLexiconConsistency(clientStore) : null),
    [tab, clientStore]
  );

  const readOnly = meta ? Boolean(meta.readOnly) : true;

  // Edits in the Phonology / Morphology / Grammar forms apply to the live translator at once
  // and are committed together with one Save.
  const updateGrammar = useCallback((next: GrammarSpecData) => {
    setGrammar(next);
    setGrammarJson(JSON.stringify(next, null, 2));
    grammarDirtyRef.current = true;
    setGrammarDirty(true);
  }, []);

  const approveWord = async (word: LexiconRow, phonemic: string): Promise<boolean> => {
    try {
      await apiFetch(`/api/lexicon/${word.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          gloss: word.gloss,
          phonemic,
          // A stored script spelling belongs to the old form; let it be recomputed if the form changed.
          scriptForm: phonemic === word.phonemic ? word.scriptForm : null,
          pos: word.pos,
          isOverride: true,
          source: 'manual',
          notes: word.notes === 'backfilled' ? null : word.notes
        })
      });
      await refreshAll();
      return true;
    } catch (err) {
      notify((err as Error).message, 'error');
      return false;
    }
  };

  const approveSentence = async ({ corpusId, english, phonemic, gloss }: { corpusId: number | null; english: string; phonemic: string; gloss: string | null }): Promise<boolean> => {
    try {
      const existing = corpusId !== null ? corpus.find(c => c.id === corpusId) : undefined;
      const sameText = (a: string | null | undefined, b: string) => (a ?? '').trim().replace(/\s+/g, ' ') === b.trim().replace(/\s+/g, ' ');
      const unchanged = Boolean(existing) && sameText(existing!.phonemic, phonemic);
      const entry = {
        english,
        phonemic,
        // The stored script and gloss describe the stored form: keep them only while it is unchanged.
        rawScript: unchanged ? existing?.rawScript ?? null : null,
        interlinearGloss: gloss ?? (unchanged ? existing?.interlinearGloss ?? null : null),
        needsReview: false,
        reviewReason: null
      };
      // A stored script that disagrees with the sentence would flag it again as soon as it is saved.
      const check = evaluateCorpusEntry(entry, clientStore);
      if (check.needsReview) {
        notify(`Not approved: ${check.reviewReason ?? 'the entry still needs review'}. Correct its script on the Corpus tab first.`, 'error');
        return false;
      }
      await apiFetch(corpusId !== null ? `/api/corpus/${corpusId}` : '/api/corpus', {
        method: corpusId !== null ? 'PUT' : 'POST',
        body: JSON.stringify(entry)
      });
      await refreshAll();
      return true;
    } catch (err) {
      notify((err as Error).message, 'error');
      return false;
    }
  };

  const saveGlyph = async ({ ruleId, phonemicSeq, scriptSeq, glyphUrl }: GlyphSaveArgs): Promise<boolean> => {
    try {
      if (ruleId !== null) {
        const rule = orthoRules.find(r => r.id === ruleId);
        if (!rule) throw new Error('That orthography rule no longer exists');
        await apiFetch(`/api/ortho-rules/${ruleId}`, {
          method: 'PUT',
          body: JSON.stringify({
            phonemicSeq: rule.phonemicSeq,
            scriptSeq: rule.scriptSeq,
            contextLeft: rule.contextLeft ?? null,
            contextRight: rule.contextRight ?? null,
            priority: rule.priority,
            direction: rule.direction,
            glyphUrl
          })
        });
      } else {
        await apiFetch('/api/ortho-rules', {
          method: 'POST',
          body: JSON.stringify({ phonemicSeq, scriptSeq, contextLeft: null, contextRight: null, priority: 100, direction: 'both', glyphUrl })
        });
      }
      notify(glyphUrl ? `Saved the shape for "${phonemicSeq}"` : `Removed the shape for "${phonemicSeq}"`);
      await refreshAll();
      return true;
    } catch (err) {
      notify((err as Error).message, 'error');
      return false;
    }
  };

  const saveGrammar = async () => {
    // Half-filled rows are kept on screen but left out of what is stored.
    const cleaned: GrammarSpecData = {
      ...grammar,
      ...(grammar.phonology ? {
        phonology: {
          ...grammar.phonology,
          phonemes: grammar.phonology.phonemes.filter(p => p.symbol.trim().length > 0),
          classes: grammar.phonology.classes.filter(c => /^[A-Z][A-Za-z0-9]*$/.test(c.name)),
          forbidden: grammar.phonology.forbidden.filter(c => c.pattern.trim().length > 0),
          rules: grammar.phonology.rules.filter(r => r.target || r.left || r.right)
        }
      } : {}),
      ...(grammar.pronouns ? { pronouns: grammar.pronouns.filter(p => p.form.trim().length > 0) } : {})
    };
    try {
      await apiFetch('/api/grammar', { method: 'PUT', body: JSON.stringify(cleaned) });
      notify('Saved language specification');
      await refreshAll({ discardGrammarEdits: true });
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const openStudioFor = (domain: JsonDomain) => {
    setStudioDomain(domain);
    setStudioText(getDomainJson(domain));
    setTab('studio');
  };

  const downloadStudioJson = () => {
    const blob = new Blob([studioText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = DOMAIN_FILENAMES[studioDomain];
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  // Lexicon columns & facets
  const lexPosOptions = useMemo(
    () => [...new Set(lexicon.map(r => r.pos))].sort().map(p => ({ value: p, label: p })),
    [lexicon]
  );
  const lexColumns: ColumnDef<LexiconRow>[] = useMemo(() => [
    { key: 'gloss', label: 'Gloss', sortable: true, sortValue: r => r.gloss, render: r => <Text weight="semibold">{r.gloss}</Text> },
    { key: 'phonemic', label: 'Phonemic', sortable: true, sortValue: r => r.phonemic, render: r => <span className="cw-mono">{r.phonemic}</span> },
    {
      key: 'script',
      label: 'Script / Glyphs',
      sortable: true,
      sortValue: r => r.scriptForm ?? r.computedScript ?? '',
      render: r => (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <OrthoScriptView script={r.scriptForm ?? r.computedScript} rules={orthoRules} size={18} />
          {r.scriptForm && <Badge size="small" appearance="outline">override</Badge>}
        </span>
      )
    },
    { key: 'pos', label: 'POS', sortable: true, sortValue: r => r.pos, render: r => <Badge size="small" appearance="tint">{r.pos}</Badge> },
    {
      key: 'source',
      label: 'Source',
      sortable: true,
      sortValue: r => `${r.isOverride ? '0' : '1'}-${r.source}`,
      render: r => (
        <Badge size="small" appearance="tint" color={r.isOverride && r.notes !== 'backfilled' ? 'success' : 'warning'}>
          {r.isOverride && r.notes !== 'backfilled' ? 'manual' : 'cypher'}
        </Badge>
      )
    },
    { key: 'notes', label: 'Notes', sortable: true, sortValue: r => r.notes ?? '', render: r => <Text size={200} style={{ opacity: 0.8 }}>{r.notes ?? ''}</Text> },
    ...(!readOnly ? [{
      key: 'actions',
      label: 'Actions',
      render: (r: LexiconRow) => (
        <div style={{ display: 'flex', gap: 4 }}>
          <Button size="small" appearance="subtle" icon={<EditRegular />} onClick={() => {
            setLexEditId(r.id);
            setLexForm({
              gloss: r.gloss,
              phonemic: r.phonemic,
              scriptForm: r.scriptForm ?? '',
              pos: r.pos,
              notes: r.notes === 'backfilled' ? '' : (r.notes ?? ''),
              source: 'manual',
              isOverride: true
            });
          }} />
          <Button size="small" appearance="subtle" icon={<DeleteRegular />} onClick={async () => {
            if (!confirm(`Delete "${r.gloss}"?`)) return;
            try {
              await apiFetch(`/api/lexicon/${r.id}`, { method: 'DELETE' });
              notify(`Deleted "${r.gloss}"`);
              await refreshAll();
            } catch (err) { notify((err as Error).message, 'error'); }
          }} />
        </div>
      )
    }] : [])
  ], [orthoRules, readOnly, apiFetch, notify, refreshAll]);

  const lexFacets: FacetFilter<LexiconRow>[] = useMemo(() => [
    { key: 'pos', label: 'POS', options: lexPosOptions, match: (r, v) => r.pos === v },
    {
      key: 'status',
      label: 'Origin',
      options: [
        { value: 'manual', label: 'Manual Overrides' },
        { value: 'backfilled', label: 'Backfilled (Cypher)' }
      ],
      match: (r, v) => v === 'manual' ? (r.isOverride && r.notes !== 'backfilled') : (!r.isOverride || r.notes === 'backfilled')
    }
  ], [lexPosOptions]);

  // Ortho columns
  const orthoColumns: ColumnDef<OrthoRuleRow>[] = useMemo(() => [
    { key: 'priority', label: 'Priority', sortable: true, sortValue: r => r.priority, render: r => <span className="cw-mono">{r.priority}</span> },
    { key: 'phonemicSeq', label: 'Phonemic', sortable: true, sortValue: r => r.phonemicSeq, render: r => <span className="cw-mono">{r.phonemicSeq}</span> },
    { key: 'scriptSeq', label: 'Script', sortable: true, sortValue: r => r.scriptSeq, render: r => <span className="cw-mono">{r.scriptSeq}</span> },
    {
      key: 'glyph',
      label: 'Glyph Preview',
      sortable: true,
      sortValue: r => r.glyphUrl ? '0' : '1',
      render: r => r.glyphUrl
        ? <img src={r.glyphUrl} alt={r.scriptSeq} width={22} height={22} className="cw-glyph-img" />
        : <Text size={200} style={{ opacity: 0.6 }}>literal</Text>
    },
    { key: 'contextLeft', label: 'Left', sortable: true, sortValue: r => r.contextLeft ?? '', render: r => <span className="cw-mono">{r.contextLeft ?? ''}</span> },
    { key: 'contextRight', label: 'Right', sortable: true, sortValue: r => r.contextRight ?? '', render: r => <span className="cw-mono">{r.contextRight ?? ''}</span> },
    { key: 'direction', label: 'Direction', sortable: true, sortValue: r => r.direction, render: r => <Badge size="small" appearance="tint">{r.direction}</Badge> },
    ...(!readOnly ? [{
      key: 'actions',
      label: 'Actions',
      render: (r: OrthoRuleRow) => (
        <div style={{ display: 'flex', gap: 4 }}>
          <Button size="small" appearance="subtle" icon={<EditRegular />} onClick={() => {
            setOrthoEditId(r.id);
            setOrthoForm({
              phonemicSeq: r.phonemicSeq,
              scriptSeq: r.scriptSeq,
              contextLeft: r.contextLeft ?? '',
              contextRight: r.contextRight ?? '',
              priority: r.priority,
              direction: r.direction,
              glyphUrl: r.glyphUrl ?? ''
            });
          }} />
          <Button size="small" appearance="subtle" icon={<DeleteRegular />} onClick={async () => {
            if (!confirm(`Delete ortho rule "${r.phonemicSeq} → ${r.scriptSeq}"?`)) return;
            try {
              await apiFetch(`/api/ortho-rules/${r.id}`, { method: 'DELETE' });
              notify('Deleted orthography rule');
              await refreshAll();
            } catch (err) { notify((err as Error).message, 'error'); }
          }} />
        </div>
      )
    }] : [])
  ], [readOnly, apiFetch, notify, refreshAll]);

  // Cypher columns
  const cypherColumns: ColumnDef<CypherRuleRow>[] = useMemo(() => [
    { key: 'priority', label: 'Priority', sortable: true, sortValue: r => r.priority, render: r => <span className="cw-mono">{r.priority}</span> },
    { key: 'ruleType', label: 'Type', sortable: true, sortValue: r => r.ruleType, render: r => <Badge size="small" appearance="tint">{r.ruleType}</Badge> },
    { key: 'pattern', label: 'Pattern', sortable: true, sortValue: r => r.pattern, render: r => <span className="cw-mono">{r.pattern || '(edge)'}</span> },
    { key: 'replacement', label: 'Replacement', sortable: true, sortValue: r => r.replacement, render: r => <span className="cw-mono">{r.replacement}</span> },
    { key: 'enabled', label: 'Enabled', sortable: true, sortValue: r => r.enabled, render: r => <Badge size="small" appearance="tint" color={r.enabled ? 'success' : 'subtle'}>{r.enabled ? 'yes' : 'no'}</Badge> },
    { key: 'notes', label: 'Notes', sortable: true, sortValue: r => r.notes ?? '', render: r => <Text size={200}>{r.notes ?? ''}</Text> },
    ...(!readOnly ? [{
      key: 'actions',
      label: 'Actions',
      render: (r: CypherRuleRow) => (
        <div style={{ display: 'flex', gap: 4 }}>
          <Button size="small" appearance="subtle" icon={<EditRegular />} onClick={() => {
            setCypherEditId(r.id);
            setCypherForm({
              ruleType: r.ruleType,
              pattern: r.pattern,
              replacement: r.replacement,
              priority: r.priority,
              enabled: r.enabled,
              notes: r.notes ?? ''
            });
          }} />
          <Button size="small" appearance="subtle" icon={<DeleteRegular />} onClick={async () => {
            if (!confirm(`Delete cypher rule "${r.pattern} → ${r.replacement}"?`)) return;
            try {
              await apiFetch(`/api/cypher-rules/${r.id}`, { method: 'DELETE' });
              notify('Deleted cypher rule');
              await refreshAll();
            } catch (err) { notify((err as Error).message, 'error'); }
          }} />
        </div>
      )
    }] : [])
  ], [readOnly, apiFetch, notify, refreshAll]);

  // Corpus columns
  const corpusColumns: ColumnDef<CorpusRow>[] = useMemo(() => [
    { key: 'english', label: 'English', sortable: true, sortValue: r => r.english, render: r => <Text weight="semibold">{r.english}</Text> },
    { key: 'phonemic', label: 'Phonemic', sortable: true, sortValue: r => r.phonemic ?? '', render: r => <span className="cw-mono">{r.phonemic ?? ''}</span> },
    {
      key: 'script',
      label: 'Script / Glyphs',
      sortable: true,
      sortValue: r => r.rawScript ?? r.phonemic ?? '',
      render: r => <OrthoScriptView script={r.rawScript ?? r.phonemic} rules={orthoRules} size={18} />
    },
    { key: 'interlinearGloss', label: 'Interlinear Gloss', sortable: true, sortValue: r => r.interlinearGloss ?? '', render: r => <span className="cw-mono">{r.interlinearGloss ?? ''}</span> },
    {
      key: 'review',
      label: 'Review',
      sortable: true,
      sortValue: r => r.needsReview,
      render: r => r.needsReview
        ? <Badge size="small" appearance="tint" color="warning">{r.reviewReason || 'Needs review'}</Badge>
        : <Badge size="small" appearance="tint" color="success">ok</Badge>
    },
    ...(!readOnly ? [{
      key: 'actions',
      label: 'Actions',
      render: (r: CorpusRow) => (
        <div style={{ display: 'flex', gap: 4 }}>
          <Button size="small" appearance="subtle" icon={<EditRegular />} onClick={() => {
            setCorpusEditId(r.id);
            setCorpusForm({
              english: r.english,
              phonemic: r.phonemic ?? '',
              rawScript: r.rawScript ?? '',
              interlinearGloss: r.interlinearGloss ?? '',
              needsReview: r.needsReview,
              reviewReason: r.reviewReason ?? ''
            });
          }} />
          <Button size="small" appearance="subtle" icon={<DeleteRegular />} onClick={async () => {
            if (!confirm(`Delete corpus entry "${r.english}"?`)) return;
            try {
              await apiFetch(`/api/corpus/${r.id}`, { method: 'DELETE' });
              notify('Deleted corpus entry');
              await refreshAll();
            } catch (err) { notify((err as Error).message, 'error'); }
          }} />
        </div>
      )
    }] : [])
  ], [orthoRules, readOnly, apiFetch, notify, refreshAll]);

  const handleGlyphUpload = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 60_000) {
      notify('Glyph image must be under 60 KB', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setOrthoForm(prev => ({ ...prev, glyphUrl: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--colorNeutralBackground2)' }}>
      <Toaster toasterId={toasterId} position="bottom-end" />

      {/* Header */}
      <header style={{
        position: 'sticky',
        top: 0,
        zIndex: 20,
        background: 'var(--colorNeutralBackground1)',
        borderBottom: '1px solid var(--colorNeutralStroke2)',
        padding: '10px 20px',
        display: 'flex',
        flexWrap: 'wrap',
        gap: 12,
        alignItems: 'center',
        justifyContent: 'space-between'
      }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <Title3 style={{ margin: 0 }}>Conlang Workbench</Title3>
            <Badge appearance="tint" color={meta?.backend === 'mongodb' ? 'brand' : 'informative'}>
              {meta?.backend === 'mongodb' ? 'MongoDB' : 'Local Seeds'}
            </Badge>
            {meta && (
              <Badge
                appearance="tint"
                color={
                  !readOnly
                    ? 'success'
                    : meta.authenticated && !meta.authorized
                      ? 'danger'
                      : 'subtle'
                }
              >
                {!readOnly
                  ? 'Editable'
                  : meta.authenticated && !meta.authorized
                    ? 'Unauthorized Account'
                    : 'Read-Only'}
              </Badge>
            )}
          </div>
          {meta?.syncedAt && (
            <Text size={100} style={{ opacity: 0.65 }}>
              Last synced: {new Date(meta.syncedAt).toLocaleString()}
            </Text>
          )}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <Button
            size="small"
            appearance="subtle"
            icon={themeMode === 'dark' ? <WeatherSunnyRegular /> : <WeatherMoonRegular />}
            onClick={toggleTheme}
            aria-label="Toggle theme"
          />

          {/* Netlify Identity Sign-in / User */}
          {netlifyUser ? (
            <Button size="small" icon={<SignOutRegular />} onClick={logoutNetlify}>
              {netlifyUser.email}
            </Button>
          ) : (
            (meta?.netlifyIdentityEnabled || netlifyReady) && (
              <Button
                size="small"
                appearance="primary"
                icon={<PersonRegular />}
                onClick={async () => {
                  if (!(await openNetlifyLogin())) {
                    notify('The sign-in window could not be opened. Reload the page and try again.', 'error');
                  }
                }}
              >
                Sign in
              </Button>
            )
          )}

          <Button size="small" icon={<ArrowSyncRegular />} onClick={() => refreshAll()}>Refresh</Button>
        </div>
      </header>

      {/* Navigation Tabs */}
      <div style={{ background: 'var(--colorNeutralBackground1)', borderBottom: '1px solid var(--colorNeutralStroke2)', padding: '0 20px', overflowX: 'auto' }}>
        <TabList selectedValue={tab} onTabSelect={(_, data) => setTab(data.value as TabKey)} style={{ flexWrap: 'wrap' }}>
          <Tab value="translator">Live Translator</Tab>
          <Tab value="review">Daily review</Tab>
          <Tab value="checklist">English checklist</Tab>
          <Tab value="lexicon">Lexicon ({lexicon.length})</Tab>
          <Tab value="phonology">Sounds</Tab>
          <Tab value="ortho">Orthography ({orthoRules.length})</Tab>
          <Tab value="glyphs">Letter shapes</Tab>
          <Tab value="morphology">Word forms</Tab>
          <Tab value="grammar">Sentence grammar</Tab>
          <Tab value="cypher">Cypher ({cypherRules.length})</Tab>
          <Tab value="corpus">Corpus ({corpus.length})</Tab>
          <Tab value="studio">JSON Studio & Checks</Tab>
        </TabList>
      </div>

      <main style={{ maxWidth: 1320, width: '100%', margin: '0 auto', padding: 20, flex: 1 }}>
        {tab === 'translator' && (
          <LiveTranslatorTab orthoRules={orthoRules} store={clientStore}  request={translatorRequest} />
        )}

        {tab === 'lexicon' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {!readOnly && (
              <Card>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <Text weight="semibold" size={400}>{lexEditId ? `Edit Lexicon Entry #${lexEditId}` : 'Add Manual Lexicon Entry'}</Text>
                  <Button size="small" icon={<CodeRegular />} onClick={() => openStudioFor('lexicon')}>Edit as JSON</Button>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end' }}>
                  <Input placeholder="Gloss" value={lexForm.gloss} onChange={(_, d) => setLexForm({ ...lexForm, gloss: d.value })} />
                  <Input placeholder="Phonemic" value={lexForm.phonemic} onChange={(_, d) => setLexForm({ ...lexForm, phonemic: d.value })} />
                  <Input placeholder="Script override (optional)" value={lexForm.scriptForm} onChange={(_, d) => setLexForm({ ...lexForm, scriptForm: d.value })} />
                  <Input placeholder="POS" value={lexForm.pos} onChange={(_, d) => setLexForm({ ...lexForm, pos: d.value })} style={{ width: 120 }} />
                  <Input placeholder="Notes" value={lexForm.notes} onChange={(_, d) => setLexForm({ ...lexForm, notes: d.value })} />
                  <Checkbox label="Manual Override" checked={lexForm.isOverride} onChange={(_, d) => setLexForm({ ...lexForm, isOverride: Boolean(d.checked) })} />
                  <Button appearance="primary" icon={lexEditId ? <SaveRegular /> : <AddRegular />} onClick={async () => {
                    try {
                      const body = {
                        gloss: lexForm.gloss.trim(),
                        phonemic: lexForm.phonemic.trim(),
                        scriptForm: lexForm.scriptForm.trim() || null,
                        pos: lexForm.pos.trim() || 'noun',
                        notes: lexForm.notes.trim() || null,
                        source: lexForm.isOverride ? 'manual' : 'cypher',
                        isOverride: lexForm.isOverride
                      };
                      await apiFetch(lexEditId ? `/api/lexicon/${lexEditId}` : '/api/lexicon', {
                        method: lexEditId ? 'PUT' : 'POST',
                        body: JSON.stringify(body)
                      });
                      notify(lexEditId ? 'Updated lexicon entry' : 'Added lexicon entry');
                      setLexEditId(null);
                      setLexForm({ gloss: '', phonemic: '', scriptForm: '', pos: 'noun', notes: '', source: 'manual', isOverride: true });
                      await refreshAll();
                    } catch (err) { notify((err as Error).message, 'error'); }
                  }}>
                    {lexEditId ? 'Update' : 'Add'}
                  </Button>
                  {lexEditId && (
                    <Button onClick={() => { setLexEditId(null); setLexForm({ gloss: '', phonemic: '', scriptForm: '', pos: 'noun', notes: '', source: 'manual', isOverride: true }); }}>Cancel</Button>
                  )}
                </div>
              </Card>
            )}
            <Card>
              <SortableFilterableTable
                rows={lexicon}
                columns={lexColumns}
                facets={lexFacets}
                searchPlaceholder="Search gloss, phonemic, notes..."
                searchText={r => `${r.gloss} ${r.phonemic} ${r.pos} ${r.notes ?? ''}`}
                defaultSortKey="gloss"
                defaultPageSize={50}
              />
            </Card>
          </div>
        )}

        {tab === 'ortho' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {!readOnly && (
              <Card>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <Text weight="semibold" size={400}>{orthoEditId ? `Edit Orthography Rule #${orthoEditId}` : 'Add Orthography Rule'}</Text>
                  <Button size="small" icon={<CodeRegular />} onClick={() => openStudioFor('orthoRules')}>Edit as JSON</Button>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end' }}>
                  <Input placeholder="Phonemic seq" value={orthoForm.phonemicSeq} onChange={(_, d) => setOrthoForm({ ...orthoForm, phonemicSeq: d.value })} style={{ width: 120 }} />
                  <Input placeholder="Script seq" value={orthoForm.scriptSeq} onChange={(_, d) => setOrthoForm({ ...orthoForm, scriptSeq: d.value })} style={{ width: 120 }} />
                  <Input placeholder="Left regex" value={orthoForm.contextLeft} onChange={(_, d) => setOrthoForm({ ...orthoForm, contextLeft: d.value })} style={{ width: 120 }} />
                  <Input placeholder="Right regex" value={orthoForm.contextRight} onChange={(_, d) => setOrthoForm({ ...orthoForm, contextRight: d.value })} style={{ width: 120 }} />
                  <Input type="number" placeholder="Priority" value={String(orthoForm.priority)} onChange={(_, d) => setOrthoForm({ ...orthoForm, priority: Number(d.value || 100) })} style={{ width: 90 }} />
                  <Dropdown value={orthoForm.direction} onOptionSelect={(_, d) => setOrthoForm({ ...orthoForm, direction: (d.optionValue ?? 'both') as typeof orthoForm.direction })} style={{ width: 110 }}>
                    <Option value="both">both</Option>
                    <Option value="encode">encode</Option>
                    <Option value="decode">decode</Option>
                  </Dropdown>
                  <Input placeholder="Glyph URL (/glyphs/a.svg or data:image/...)" value={orthoForm.glyphUrl} onChange={(_, d) => setOrthoForm({ ...orthoForm, glyphUrl: d.value })} style={{ minWidth: 230, flex: 1 }} />
                  <input
                    ref={glyphFileInputRef}
                    type="file"
                    accept="image/png,image/svg+xml,image/webp,image/gif,image/jpeg"
                    style={{ display: 'none' }}
                    onChange={e => handleGlyphUpload(e.target.files?.[0])}
                  />
                  <Button size="small" onClick={() => glyphFileInputRef.current?.click()}>Upload Image</Button>
                  <Button appearance="primary" onClick={async () => {
                    try {
                      const body = {
                        phonemicSeq: orthoForm.phonemicSeq,
                        scriptSeq: orthoForm.scriptSeq,
                        contextLeft: orthoForm.contextLeft || null,
                        contextRight: orthoForm.contextRight || null,
                        priority: orthoForm.priority,
                        direction: orthoForm.direction,
                        glyphUrl: orthoForm.glyphUrl.trim() || null
                      };
                      await apiFetch(orthoEditId ? `/api/ortho-rules/${orthoEditId}` : '/api/ortho-rules', {
                        method: orthoEditId ? 'PUT' : 'POST',
                        body: JSON.stringify(body)
                      });
                      notify(orthoEditId ? 'Updated orthography rule' : 'Added orthography rule');
                      setOrthoEditId(null);
                      setOrthoForm({ phonemicSeq: '', scriptSeq: '', contextLeft: '', contextRight: '', priority: 100, direction: 'both', glyphUrl: '' });
                      await refreshAll();
                    } catch (err) { notify((err as Error).message, 'error'); }
                  }}>{orthoEditId ? 'Update' : 'Add'}</Button>
                  {orthoEditId && <Button onClick={() => { setOrthoEditId(null); setOrthoForm({ phonemicSeq: '', scriptSeq: '', contextLeft: '', contextRight: '', priority: 100, direction: 'both', glyphUrl: '' }); }}>Cancel</Button>}
                </div>

                {/* Built-in SVG Glyph Picker */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10, alignItems: 'center' }}>
                  <Text size={200} style={{ opacity: 0.75 }}>Built-in glyphs:</Text>
                  {BUILTIN_GLYPHS.map(g => (
                    <Button
                      key={g.url}
                      size="small"
                      appearance={orthoForm.glyphUrl === g.url ? 'primary' : 'outline'}
                      onClick={() => setOrthoForm({ ...orthoForm, glyphUrl: g.url })}
                      style={{ minWidth: 50 }}
                    >
                      <img src={g.url} alt={g.label} width={16} height={16} className="cw-glyph-img" style={{ marginRight: 4 }} />
                      {g.label}
                    </Button>
                  ))}
                  {orthoForm.glyphUrl && (
                    <Button size="small" appearance="subtle" onClick={() => setOrthoForm({ ...orthoForm, glyphUrl: '' })}>Clear</Button>
                  )}
                </div>
              </Card>
            )}
            <Card>
              <SortableFilterableTable
                rows={orthoRules}
                columns={orthoColumns}
                facets={[{
                  key: 'direction',
                  label: 'Direction',
                  options: [{ value: 'both', label: 'both' }, { value: 'encode', label: 'encode' }, { value: 'decode', label: 'decode' }],
                  match: (r, v) => r.direction === v
                }, {
                  key: 'glyph',
                  label: 'Glyph',
                  options: [{ value: 'yes', label: 'Image Glyph' }, { value: 'no', label: 'Literal Only' }],
                  match: (r, v) => v === 'yes' ? Boolean(r.glyphUrl) : !r.glyphUrl
                }]}
                searchPlaceholder="Search phonemic or script seq..."
                searchText={r => `${r.phonemicSeq} ${r.scriptSeq} ${r.contextLeft ?? ''} ${r.contextRight ?? ''}`}
                defaultSortKey="priority"
              />
            </Card>
          </div>
        )}

        {tab === 'review' && (
          <DailyReviewTab
            lexicon={lexicon}
            corpus={corpus}
            orthoRules={orthoRules}
            store={clientStore}
            readOnly={readOnly}
            onApproveWord={approveWord}
            onApproveSentence={approveSentence}
          />
        )}

        {tab === 'checklist' && (
          <EnglishChecklistTab
            store={clientStore}
            featureAnalysis={isFeatureAnalysisOn(grammar)}
            onTry={sentence => { setTranslatorRequest({ text: sentence }); setTab('translator'); }}
            onAddRule={() => setTab('morphology')}
          />
        )}

        {tab === 'glyphs' && (
          <GlyphStudio
            orthoRules={orthoRules}
            phonemes={grammar.phonology?.phonemes ?? []}
            readOnly={readOnly}
            onSave={saveGlyph}
          />
        )}

        {tab === 'cypher' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {!readOnly && (
              <Card>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <Text weight="semibold" size={400}>{cypherEditId ? `Edit Cypher Rule #${cypherEditId}` : 'Add Cypher Rule'}</Text>
                  <Button size="small" icon={<CodeRegular />} onClick={() => openStudioFor('cypherRules')}>Edit as JSON</Button>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end' }}>
                  <Dropdown value={cypherForm.ruleType} onOptionSelect={(_, d) => setCypherForm({ ...cypherForm, ruleType: (d.optionValue ?? 'char_map') as CypherRuleRow['ruleType'] })} style={{ width: 140 }}>
                    <Option value="char_map">char_map</Option>
                    <Option value="prefix">prefix</Option>
                    <Option value="suffix">suffix</Option>
                    <Option value="sound_change">sound_change</Option>
                  </Dropdown>
                  <Input placeholder="Pattern" value={cypherForm.pattern} onChange={(_, d) => setCypherForm({ ...cypherForm, pattern: d.value })} style={{ width: 140 }} />
                  <Input placeholder="Replacement" value={cypherForm.replacement} onChange={(_, d) => setCypherForm({ ...cypherForm, replacement: d.value })} style={{ width: 140 }} />
                  <Input type="number" placeholder="Priority" value={String(cypherForm.priority)} onChange={(_, d) => setCypherForm({ ...cypherForm, priority: Number(d.value || 100) })} style={{ width: 90 }} />
                  <Input placeholder="Notes" value={cypherForm.notes} onChange={(_, d) => setCypherForm({ ...cypherForm, notes: d.value })} style={{ flex: 1 }} />
                  <Checkbox label="Enabled" checked={cypherForm.enabled} onChange={(_, d) => setCypherForm({ ...cypherForm, enabled: Boolean(d.checked) })} />
                  <Button appearance="primary" onClick={async () => {
                    try {
                      const body = {
                        ruleType: cypherForm.ruleType,
                        pattern: cypherForm.pattern,
                        replacement: cypherForm.replacement,
                        priority: cypherForm.priority,
                        enabled: cypherForm.enabled,
                        notes: cypherForm.notes.trim() || null
                      };
                      await apiFetch(cypherEditId ? `/api/cypher-rules/${cypherEditId}` : '/api/cypher-rules', {
                        method: cypherEditId ? 'PUT' : 'POST',
                        body: JSON.stringify(body)
                      });
                      notify(cypherEditId ? 'Updated cypher rule' : 'Added cypher rule');
                      setCypherEditId(null);
                      setCypherForm({ ruleType: 'char_map', pattern: '', replacement: '', priority: 100, enabled: true, notes: '' });
                      await refreshAll();
                    } catch (err) { notify((err as Error).message, 'error'); }
                  }}>{cypherEditId ? 'Update' : 'Add'}</Button>
                  {cypherEditId && <Button onClick={() => { setCypherEditId(null); setCypherForm({ ruleType: 'char_map', pattern: '', replacement: '', priority: 100, enabled: true, notes: '' }); }}>Cancel</Button>}
                </div>
              </Card>
            )}
            <Card>
              <SortableFilterableTable
                rows={cypherRules}
                columns={cypherColumns}
                facets={[{
                  key: 'type',
                  label: 'Type',
                  options: [
                    { value: 'char_map', label: 'char_map' },
                    { value: 'prefix', label: 'prefix' },
                    { value: 'suffix', label: 'suffix' },
                    { value: 'sound_change', label: 'sound_change' }
                  ],
                  match: (r, v) => r.ruleType === v
                }, {
                  key: 'enabled',
                  label: 'Enabled',
                  options: [{ value: 'true', label: 'Enabled' }, { value: 'false', label: 'Disabled' }],
                  match: (r, v) => String(r.enabled) === v
                }]}
                searchPlaceholder="Search pattern, replacement, notes..."
                searchText={r => `${r.ruleType} ${r.pattern} ${r.replacement} ${r.notes ?? ''}`}
                defaultSortKey="priority"
              />
            </Card>
          </div>
        )}

        {(tab === 'phonology' || tab === 'morphology' || tab === 'grammar') && (
          <div className="cw-save-bar">
            <Text size={200}>
              {grammarDirty
                ? 'You have unsaved changes. They already apply to the Live Translator in this browser tab.'
                : 'Changes here apply to the Live Translator immediately and are stored when you save.'}
              {' '}
              <span className="cw-muted">
                {meta?.backend === 'mongodb'
                  ? 'Saving writes to the database; the scheduled export then commits it to data/seed in the repository.'
                  : 'No database is connected: saved changes are held in memory and are lost when the server restarts.'}
              </span>
            </Text>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              {grammarDirty && <Badge appearance="tint" color="warning">Unsaved</Badge>}
              {grammarDirty && (
                <Button size="small" onClick={() => refreshAll({ discardGrammarEdits: true })}>Discard</Button>
              )}
              <Button
                size="small"
                appearance="primary"
                icon={<SaveRegular />}
                disabled={readOnly || !grammarDirty}
                onClick={saveGrammar}
                title={readOnly ? 'Sign in to save' : undefined}
              >
                {readOnly ? 'Sign in to save' : 'Save'}
              </Button>
            </div>
          </div>
        )}

        {tab === 'phonology' && (
          <PhonologyTab grammar={grammar} onChange={updateGrammar} lexicon={lexicon} />
        )}

        {tab === 'morphology' && (
          <MorphologyTab grammar={grammar} onChange={updateGrammar} store={clientStore} corpus={corpus} orthoRules={orthoRules} />
        )}

        {tab === 'grammar' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <GrammarTab grammar={grammar} onChange={updateGrammar} />
            <Card>
              <details>
                <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Advanced: edit the whole language specification as JSON</summary>
                <div style={{ marginTop: 10 }}>
                  <JsonMonacoEditor
                    domain="grammar"
                    value={grammarJson}
                    onChange={setGrammarJson}
                    readOnly={readOnly}
                    height="340px"
                    applyLabel="Save JSON"
                    onApply={async content => {
                      try {
                        await apiFetch('/api/import-json', { method: 'PUT', body: JSON.stringify({ domain: 'grammar', content }) });
                        notify('Saved language specification JSON');
                        await refreshAll({ discardGrammarEdits: true });
                      } catch (err) { notify((err as Error).message, 'error'); }
                    }}
                  />
                </div>
              </details>
            </Card>
          </div>
        )}

        {tab === 'corpus' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {!readOnly && (
              <Card>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <Text weight="semibold" size={400}>{corpusEditId ? `Edit Corpus Entry #${corpusEditId}` : 'Add Corpus Entry'}</Text>
                  <Button size="small" icon={<CodeRegular />} onClick={() => openStudioFor('corpus')}>Edit as JSON</Button>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end' }}>
                  <Input placeholder="English" value={corpusForm.english} onChange={(_, d) => setCorpusForm({ ...corpusForm, english: d.value })} style={{ flex: 1 }} />
                  <Input placeholder="Phonemic" value={corpusForm.phonemic} onChange={(_, d) => setCorpusForm({ ...corpusForm, phonemic: d.value })} style={{ flex: 1 }} />
                  <Input placeholder="Raw script" value={corpusForm.rawScript} onChange={(_, d) => setCorpusForm({ ...corpusForm, rawScript: d.value })} />
                  <Input placeholder="Interlinear gloss" value={corpusForm.interlinearGloss} onChange={(_, d) => setCorpusForm({ ...corpusForm, interlinearGloss: d.value })} style={{ flex: 1 }} />
                  <Checkbox label="Needs Review" checked={corpusForm.needsReview} onChange={(_, d) => setCorpusForm({ ...corpusForm, needsReview: Boolean(d.checked) })} />
                  <Button appearance="primary" onClick={async () => {
                    try {
                      const body = {
                        english: corpusForm.english.trim(),
                        phonemic: corpusForm.phonemic.trim() || null,
                        rawScript: corpusForm.rawScript.trim() || null,
                        interlinearGloss: corpusForm.interlinearGloss.trim() || null,
                        needsReview: corpusForm.needsReview,
                        reviewReason: corpusForm.reviewReason.trim() || null
                      };
                      await apiFetch(corpusEditId ? `/api/corpus/${corpusEditId}` : '/api/corpus', {
                        method: corpusEditId ? 'PUT' : 'POST',
                        body: JSON.stringify(body)
                      });
                      notify(corpusEditId ? 'Updated corpus entry' : 'Added corpus entry');
                      setCorpusEditId(null);
                      setCorpusForm({ english: '', phonemic: '', rawScript: '', interlinearGloss: '', needsReview: false, reviewReason: '' });
                      await refreshAll();
                    } catch (err) { notify((err as Error).message, 'error'); }
                  }}>{corpusEditId ? 'Update' : 'Add'}</Button>
                  {corpusEditId && <Button onClick={() => { setCorpusEditId(null); setCorpusForm({ english: '', phonemic: '', rawScript: '', interlinearGloss: '', needsReview: false, reviewReason: '' }); }}>Cancel</Button>}
                </div>
              </Card>
            )}
            <CorpusCheckCard store={clientStore} />
            <Card>
              <SortableFilterableTable
                rows={corpus}
                columns={corpusColumns}
                facets={[{
                  key: 'review',
                  label: 'Review',
                  options: [{ value: 'flagged', label: 'Needs Review' }, { value: 'ok', label: 'Clean' }],
                  match: (r, v) => v === 'flagged' ? r.needsReview : !r.needsReview
                }]}
                searchPlaceholder="Search English, phonemic, gloss..."
                searchText={r => `${r.english} ${r.phonemic ?? ''} ${r.rawScript ?? ''} ${r.interlinearGloss ?? ''} ${r.reviewReason ?? ''}`}
                defaultSortKey="english"
              />
            </Card>
          </div>
        )}

        {tab === 'studio' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <Card>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <div>
                  <Text weight="semibold" size={400} style={{ display: 'block' }}>Monaco JSON Studio (Live Schema + Zod + Regex Checking)</Text>
                  <Text size={200} style={{ opacity: 0.75 }}>Validate and edit any conlang domain directly with real-time inline error markers.</Text>
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <Dropdown
                    value={studioDomain}
                    onOptionSelect={(_, d) => {
                      const next = (d.optionValue ?? 'grammar') as JsonDomain;
                      setStudioDomain(next);
                    }}
                  >
                    <Option value="grammar">grammar</Option>
                    <Option value="lexicon">lexicon</Option>
                    <Option value="orthoRules">orthoRules</Option>
                    <Option value="cypherRules">cypherRules</Option>
                    <Option value="corpus">corpus</Option>
                  </Dropdown>
                  <Button size="small" icon={<ArrowDownloadRegular />} onClick={downloadStudioJson}>
                    Download JSON
                  </Button>
                </div>
              </div>
              <JsonMonacoEditor
                domain={studioDomain}
                value={studioText}
                onChange={setStudioText}
                readOnly={readOnly}
                height="440px"
                applyLabel={`Replace ${studioDomain} from JSON`}
                onApply={async content => {
                  try {
                    const res = await apiFetch('/api/import-json', {
                      method: 'PUT',
                      body: JSON.stringify({ domain: studioDomain, content })
                    });
                    notify(`Applied ${res.applied} record(s) to ${studioDomain}`);
                    // An imported grammar replaces whatever was still unsaved in the forms.
                    await refreshAll({ discardGrammarEdits: studioDomain === 'grammar' });
                  } catch (err) { notify((err as Error).message, 'error'); }
                }}
              />
            </Card>

            <Card>
              <Text weight="semibold" size={400} style={{ display: 'block', marginBottom: 8 }}>
                Consistency Checks ({checks ? `${checks.checkedCount} entries checked — ${checks.roundTripIssues.length} round-trip issues, ${checks.collisions.length} collisions` : 'Loading...'})
              </Text>
              {checks && checks.roundTripIssues.length > 0 && (
                <div style={{ marginBottom: 12 }}>
                  <Text weight="semibold" size={300} style={{ display: 'block', marginBottom: 6 }}>Round-Trip Issues</Text>
                  <SortableFilterableTable
                    rows={checks.roundTripIssues}
                    columns={[
                      { key: 'gloss', label: 'Gloss', sortable: true, sortValue: r => r.gloss, render: r => r.gloss },
                      { key: 'phonemic', label: 'Phonemic', sortable: true, sortValue: r => r.phonemic, render: r => <span className="cw-mono">{r.phonemic}</span> },
                      { key: 'script', label: 'Script', sortable: true, sortValue: r => r.script, render: r => <OrthoScriptView script={r.script} rules={orthoRules} size={18} /> },
                      { key: 'decoded', label: 'Decoded', sortable: true, sortValue: r => r.decoded.join(','), render: r => <span className="cw-mono">{r.decoded.join(', ') || '(none)'}</span> }
                    ]}
                    searchText={r => `${r.gloss} ${r.phonemic} ${r.script}`}
                    defaultPageSize={25}
                  />
                </div>
              )}
              {checks && checks.collisions.length > 0 && (
                <div>
                  <Text weight="semibold" size={300} style={{ display: 'block', marginBottom: 6 }}>Homograph Collisions</Text>
                  <SortableFilterableTable
                    rows={checks.collisions.map((c, idx) => ({ ...c, id: idx }))}
                    columns={[
                      { key: 'script', label: 'Script', sortable: true, sortValue: r => r.script, render: r => <OrthoScriptView script={r.script} rules={orthoRules} size={18} /> },
                      { key: 'phonemes', label: 'Phonemes', sortable: true, sortValue: r => r.phonemes.join(', '), render: r => <span className="cw-mono">{r.phonemes.join(', ')}</span> }
                    ]}
                    searchText={r => `${r.script} ${r.phonemes.join(' ')}`}
                    defaultPageSize={25}
                  />
                </div>
              )}
              {checks && checks.roundTripIssues.length === 0 && checks.collisions.length === 0 && (
                <Badge appearance="tint" color="success">No round-trip issues or homograph collisions detected.</Badge>
              )}
            </Card>
          </div>
        )}
      </main>
    </div>
  );
}
