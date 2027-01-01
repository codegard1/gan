'use client';

import React, { useMemo, useState } from 'react';
import { Badge, Button, Card, Text } from '@fluentui/react-components';
import type { ConlangStore } from '../core/store.js';
import { assessPhenomena, type PhenomenonResult, type PhenomenonStatus } from '../engine/english-phenomena.js';
import { SectionTitle } from './forms';

const STATUS: Record<PhenomenonStatus, { label: string; color: 'success' | 'warning' | 'danger'; help: string }> = {
  mapped: { label: 'Mapped', color: 'success', help: 'Recognised, and your settings or rules say what to do with it. Check that the result is what you want.' },
  needs_rule: { label: 'Needs your rule', color: 'warning', help: 'Recognised, but nothing says how your language expresses it, so it is left out.' },
  unanalysed: { label: 'Not recognised yet', color: 'danger', help: 'The translator does not understand this construction; the words are translated one by one.' }
};

type Filter = 'all' | PhenomenonStatus;

export function EnglishChecklistTab({
  store,
  featureAnalysis,
  onTry,
  onAddRule
}: {
  store: ConlangStore;
  featureAnalysis: boolean;
  onTry: (sentence: string) => void;
  onAddRule: () => void;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const results = useMemo(() => assessPhenomena(store), [store]);
  const count = (status: PhenomenonStatus) => results.filter(r => r.status === status).length;

  const groups = useMemo(() => {
    const map = new Map<string, PhenomenonResult[]>();
    for (const r of results) {
      if (filter !== 'all' && r.status !== filter) continue;
      const list = map.get(r.phenomenon.group) ?? [];
      list.push(r);
      map.set(r.phenomenon.group, list);
    }
    return [...map.entries()];
  }, [results, filter]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Card>
        <SectionTitle sub="Everything English does that your language may do differently. Each row is translated live with your current rules, so this is both a to-do list and a record of what is settled. Work through it in any order.">
          English, construction by construction
        </SectionTitle>
        {!featureAnalysis && (
          <Text size={200} style={{ display: 'block', marginBottom: 8, color: 'var(--colorPaletteMarigoldForeground1)' }}>
            Grammar analysis is switched off under Word forms, so endings and helper words are being translated as they stand.
          </Text>
        )}
        <div className="cw-check-filters" role="tablist" aria-label="Filter by status">
          <button type="button" role="tab" aria-selected={filter === 'all'} className={filter === 'all' ? 'cw-check-filter-on' : ''} onClick={() => setFilter('all')}>
            All <strong>{results.length}</strong>
          </button>
          {(Object.keys(STATUS) as PhenomenonStatus[]).map(status => (
            <button key={status} type="button" role="tab" aria-selected={filter === status} className={filter === status ? 'cw-check-filter-on' : ''} onClick={() => setFilter(status)} title={STATUS[status].help}>
              <span className={`cw-check-dot cw-check-dot-${status}`} /> {STATUS[status].label} <strong>{count(status)}</strong>
            </button>
          ))}
        </div>
      </Card>

      {groups.map(([group, rows]) => (
        <Card key={group}>
          <Text weight="semibold" size={400} style={{ display: 'block', marginBottom: 6 }}>{group}</Text>
          <div className="cw-grid-wrap">
            <table className="cw-grid cw-check-table">
              <thead>
                <tr>
                  <th style={{ width: 150 }}>Status</th>
                  <th style={{ width: '30%' }}>What English does</th>
                  <th>Example</th>
                  <th>Your language now</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ phenomenon: p, status, phonemic, gloss, missing, error }) => (
                  <tr key={p.id}>
                    <td>
                      <Badge appearance="tint" color={STATUS[status].color} title={STATUS[status].help}>{STATUS[status].label}</Badge>
                    </td>
                    <td>
                      <Text size={200} weight="semibold" style={{ display: 'block' }}>{p.name}</Text>
                      <Text size={200} className="cw-muted">{p.explain}</Text>
                    </td>
                    <td>
                      <button type="button" className="cw-check-example" onClick={() => onTry(p.example)} title="Open in the Live Translator">
                        {p.example}
                      </button>
                    </td>
                    <td>
                      {error ? (
                        <Text size={200} style={{ color: 'var(--colorPaletteRedForeground1)' }}>{error}</Text>
                      ) : (
                        <>
                          <span className="cw-mono" style={{ display: 'block', fontWeight: 600 }}>{phonemic}</span>
                          <span className="cw-mono cw-muted" style={{ display: 'block', fontSize: '0.75rem' }}>{gloss}</span>
                        </>
                      )}
                      {status === 'needs_rule' && (
                        <div style={{ marginTop: 4, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                          {missing.map(m => <span key={m} className="cw-chip cw-chip-warn">{m.replace(/_/g, ' ')}</span>)}
                          <Button size="small" appearance="subtle" onClick={onAddRule}>Add a rule</Button>
                        </div>
                      )}
                      {status === 'mapped' && p.setting && (
                        <span className="cw-help" style={{ display: 'block', marginTop: 2 }}>{p.setting}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ))}
    </div>
  );
}
