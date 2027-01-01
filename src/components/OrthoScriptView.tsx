'use client';

import React, { useMemo } from 'react';
import { Tooltip } from '@fluentui/react-components';
import type { OrthoRuleRow } from './types';

export type ScriptSegment = {
  text: string;
  glyphUrl: string | null;
  phonemicSeq: string | null;
};

export function segmentScriptClient(script: string, rules: OrthoRuleRow[]): ScriptSegment[] {
  const glyphRules = rules
    .filter(r => r.scriptSeq.length > 0 && Boolean(r.glyphUrl))
    .sort((a, b) => b.scriptSeq.length - a.scriptSeq.length || a.priority - b.priority);
  if (glyphRules.length === 0 || !script) {
    return script ? [{ text: script, glyphUrl: null, phonemicSeq: null }] : [];
  }
  const segments: ScriptSegment[] = [];
  let plain = '';
  for (let i = 0; i < script.length;) {
    const matched = glyphRules.find(r => script.startsWith(r.scriptSeq, i));
    if (matched) {
      if (plain) {
        segments.push({ text: plain, glyphUrl: null, phonemicSeq: null });
        plain = '';
      }
      segments.push({
        text: matched.scriptSeq,
        glyphUrl: matched.glyphUrl,
        phonemicSeq: matched.phonemicSeq
      });
      i += matched.scriptSeq.length;
    } else {
      const ch = String.fromCodePoint(script.codePointAt(i)!);
      plain += ch;
      i += ch.length;
    }
  }
  if (plain) segments.push({ text: plain, glyphUrl: null, phonemicSeq: null });
  return segments;
}

export function OrthoScriptView({
  script,
  rules,
  size = 18,
  showLiteralHint = false,
  className = ''
}: {
  script: string | null | undefined;
  rules: OrthoRuleRow[];
  size?: number;
  showLiteralHint?: boolean;
  className?: string;
}) {
  const text = script ?? '';
  const segments = useMemo(() => segmentScriptClient(text, rules), [text, rules]);

  if (!text) return <span className="cw-muted">—</span>;

  const hasGlyph = segments.some(s => Boolean(s.glyphUrl));
  return (
    <span className={`cw-ortho-run ${className}`} title={text} style={{ display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, verticalAlign: 'middle' }}>
      {segments.map((seg, idx) => {
        if (!seg.glyphUrl) {
          return (
            <span key={idx} className="cw-mono" style={{ whiteSpace: 'pre-wrap' }}>
              {seg.text}
            </span>
          );
        }
        return (
          <Tooltip
            key={idx}
            content={`${seg.phonemicSeq ?? '?'} → "${seg.text}"`}
            relationship="label"
          >
            <img
              src={seg.glyphUrl}
              alt={seg.text}
              width={size}
              height={size}
              className="cw-glyph-img"
              style={{
                width: size,
                height: size,
                objectFit: 'contain',
                display: 'inline-block',
                verticalAlign: 'middle'
              }}
            />
          </Tooltip>
        );
      })}
      {showLiteralHint && hasGlyph && (
        <span className="cw-mono cw-literal-hint" style={{ fontSize: '0.72rem', opacity: 0.65, marginLeft: 6 }}>
          ({segments.map(seg => (seg.glyphUrl && /^[\uE000-\uF8FF]+$/.test(seg.text) ? `[${seg.phonemicSeq ?? '?'}]` : seg.text)).join('')})
        </span>
      )}
    </span>
  );
}
