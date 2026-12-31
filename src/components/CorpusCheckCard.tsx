'use client';

import React, { useMemo, useState } from 'react';
import { Badge, Card, Switch, Text } from '@fluentui/react-components';
import type { ConlangStore } from '../core/store.js';
import { checkCorpus } from '../engine/corpus-check.js';
import { SectionTitle } from './forms';

export function CorpusCheckCard({ store }: { store: ConlangStore }) {
  const [showPassing, setShowPassing] = useState(false);
  const report = useMemo(() => checkCorpus(store), [store]);
  const rows = report.rows.filter(r => showPassing || !r.pass);

  return (
    <Card>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, flexWrap: 'wrap' }}>
        <SectionTitle sub="Every sentence below that has a transcription is translated with the current rules and compared. Add sentences you know are right; when a later rule change breaks one, it shows up here.">
          Translation check
        </SectionTitle>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Badge appearance="tint" color={report.passed === report.checked ? 'success' : 'warning'}>
            {report.passed} of {report.checked} match
          </Badge>
          {report.skipped > 0 && <Badge appearance="outline">{report.skipped} skipped (no transcription or flagged for review)</Badge>}
          <Switch checked={showPassing} onChange={(_, d) => setShowPassing(d.checked)} label="Show matching" />
        </div>
      </div>
      {rows.length === 0 ? (
        <Text size={200} className="cw-muted">
          {report.checked === 0 ? 'No corpus sentences with a transcription yet.' : 'Every checked sentence matches.'}
        </Text>
      ) : (
        <div className="cw-grid-wrap">
          <table className="cw-grid">
            <thead>
              <tr><th style={{ width: 36 }} /><th>English</th><th>Expected</th><th>Translator gives</th></tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id}>
                  <td style={{ textAlign: 'center' }}>
                    <Badge size="small" appearance="filled" color={r.pass ? 'success' : 'danger'}>{r.pass ? 'ok' : 'diff'}</Badge>
                  </td>
                  <td style={{ padding: '6px 8px' }}>{r.english}</td>
                  <td style={{ padding: '6px 8px' }} className="cw-mono">{r.expected}</td>
                  <td style={{ padding: '6px 8px' }} className="cw-mono">
                    {r.error ? <span style={{ color: 'var(--colorPaletteRedForeground1)' }}>{r.error}</span> : r.actual}
                    {r.unmarked.length > 0 && (
                      <div className="cw-help" style={{ fontFamily: 'inherit' }}>not yet covered: {r.unmarked.join('; ')}</div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
