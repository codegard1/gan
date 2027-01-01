'use client';

import React, { useMemo } from 'react';
import { Badge, Button, Card, Text } from '@fluentui/react-components';
import { analyseParameters, type Finding, type FindingStatus } from '../core/parameters.js';
import type { GrammarSpec } from '../core/types.js';
import { SectionTitle } from './forms';

const STATUS: Record<FindingStatus, { label: string; color: 'success' | 'warning' | 'informative' | 'subtle' }> = {
  holds: { label: 'Holds', color: 'success' },
  unusual: { label: 'Unusual', color: 'warning' },
  note: { label: 'Note', color: 'informative' },
  not_applicable: { label: 'No prediction', color: 'subtle' }
};

const STRENGTH: Record<Finding['strength'], string> = {
  absolute: 'stated without exceptions',
  tendency: 'statistical tendency',
  principle: 'principle'
};

export function ParametersCard({ grammar, onChange }: { grammar: GrammarSpec; onChange: (next: GrammarSpec) => void }) {
  const report = useMemo(() => analyseParameters(grammar), [grammar]);
  const applicable = report.findings.filter(f => f.status === 'holds' || f.status === 'unusual');
  const unusual = applicable.filter(f => f.status === 'unusual');
  const order: FindingStatus[] = ['unusual', 'note', 'holds', 'not_applicable'];
  const findings = [...report.findings].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));

  return (
    <Card>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, flexWrap: 'wrap' }}>
        <SectionTitle sub="Your settings below, read as parameter values, each with the translation step it switches, and compared with what is known about human languages. “Unusual” is not an error: the statistical universals have natural-language exceptions, and a constructed language is free to break any of them. It only shows where your design leaves the attested range.">
          Parameters and universals
        </SectionTitle>
        <Badge appearance="tint" color={unusual.length === 0 ? 'success' : 'warning'}>
          {applicable.length - unusual.length} of {applicable.length} applicable universals hold
        </Badge>
      </div>

      <div className="cw-param-layout">
        <div>
          <dl className="cw-param-list">
            {report.parameters.map(p => (
              <div key={p.id} className="cw-param-row">
                <dt>{p.name}</dt>
                <dd>
                  <span className="cw-param-value">{p.value}</span>
                  <span className="cw-param-detail">{p.detail}</span>
                  <span className="cw-param-op"><strong>In the translator.</strong> {p.operation}</span>
                  {p.id === 'head' && (
                    <ul className="cw-head-list">
                      {report.heads.map(h => (
                        <li key={h.phrase}>
                          <span className={`cw-head-tag cw-head-${h.direction}`}>{h.direction === 'initial' ? 'head first' : 'head last'}</span>
                          {h.phrase}: {h.example}
                        </li>
                      ))}
                    </ul>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <ul className="cw-finding-list">
          {findings.map(f => (
            <li key={f.id} className={`cw-finding cw-finding-${f.status}`}>
              <div className="cw-finding-head">
                <Badge size="small" appearance={f.status === 'not_applicable' ? 'outline' : 'filled'} color={STATUS[f.status].color}>{STATUS[f.status].label}</Badge>
                <Text size={200} weight="semibold">{f.source}</Text>
                <Text size={100} className="cw-muted">{STRENGTH[f.strength]}</Text>
              </div>
              <Text size={200} style={{ display: 'block' }}>{f.claim}</Text>
              <Text size={200} className="cw-finding-detail">{f.detail}</Text>
              {f.fix && (
                <div style={{ marginTop: 6 }}>
                  <Button size="small" onClick={() => onChange(f.fix!.apply(grammar))}>{f.fix.label}</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}
