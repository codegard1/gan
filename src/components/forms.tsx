'use client';

import React, { useEffect, useState } from 'react';
import { Button, Text } from '@fluentui/react-components';
import { AddRegular, ArrowDownRegular, ArrowUpRegular, DeleteRegular } from '@fluentui/react-icons';

/** Shared building blocks for the language-specification forms. */

export type GridOption = { value: string; label: string };

export type GridColumn<T> = {
  key: keyof T & string;
  label: string;
  kind: 'text' | 'select' | 'checkbox' | 'number' | 'tags';
  options?: GridOption[] | ((row: T) => GridOption[]);
  width?: number | string;
  placeholder?: string;
  mono?: boolean;
  hint?: string;
};

/** Text input that commits on blur / Enter so half-typed values never reach the engine. */
export function CommitInput({
  value,
  onCommit,
  placeholder,
  mono,
  disabled,
  ariaLabel,
  type = 'text'
}: {
  value: string;
  onCommit: (value: string) => void;
  placeholder?: string;
  mono?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  type?: 'text' | 'number';
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      className={`cw-field-input${mono ? ' cw-mono' : ''}`}
      type={type}
      value={draft}
      placeholder={placeholder}
      disabled={disabled}
      aria-label={ariaLabel}
      onChange={e => setDraft(e.target.value)}
      onBlur={() => { if (draft !== value) onCommit(draft); }}
      onKeyDown={e => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') setDraft(value);
      }}
    />
  );
}

export function parseTags(text: string): string[] {
  return text.split(/[,\s]+/).map(s => s.trim()).filter(Boolean);
}

export function SelectInput({
  value,
  options,
  onChange,
  disabled,
  ariaLabel
}: {
  value: string;
  options: GridOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const known = options.some(o => o.value === value);
  return (
    <select
      className="cw-field-input"
      value={value}
      disabled={disabled}
      aria-label={ariaLabel}
      onChange={e => onChange(e.target.value)}
    >
      {!known && <option value={value}>{value || '—'}</option>}
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export function EditableGrid<T extends Record<string, any>>({
  rows,
  columns,
  onChange,
  makeRow,
  readOnly,
  allowReorder,
  addLabel = 'Add row',
  emptyText = 'Nothing entered yet.',
  rowError
}: {
  rows: T[];
  columns: GridColumn<T>[];
  onChange: (rows: T[]) => void;
  makeRow: () => T;
  readOnly?: boolean;
  allowReorder?: boolean;
  addLabel?: string;
  emptyText?: string;
  rowError?: (row: T, index: number) => string | null;
}) {
  const update = (index: number, key: string, value: unknown) => {
    onChange(rows.map((row, i) => (i === index ? { ...row, [key]: value } : row)));
  };
  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= rows.length) return;
    const next = [...rows];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  return (
    <div>
      {rows.length === 0 ? (
        <Text size={200} className="cw-muted" style={{ display: 'block', margin: '6px 0 10px' }}>{emptyText}</Text>
      ) : (
        <div className="cw-grid-wrap">
          <table className="cw-grid">
            <thead>
              <tr>
                {allowReorder && <th style={{ width: 54 }}>Order</th>}
                {columns.map(col => (
                  <th key={col.key} style={{ width: col.width }} title={col.hint}>{col.label}</th>
                ))}
                <th style={{ width: 36 }} />
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => {
                const error = rowError?.(row, index) ?? null;
                return (
                  <React.Fragment key={index}>
                    <tr className={error ? 'cw-grid-row-error' : undefined}>
                      {allowReorder && (
                        <td>
                          <div style={{ display: 'flex', gap: 2 }}>
                            <button type="button" className="cw-icon-btn" disabled={readOnly || index === 0} onClick={() => move(index, -1)} aria-label="Move up"><ArrowUpRegular /></button>
                            <button type="button" className="cw-icon-btn" disabled={readOnly || index === rows.length - 1} onClick={() => move(index, 1)} aria-label="Move down"><ArrowDownRegular /></button>
                          </div>
                        </td>
                      )}
                      {columns.map(col => {
                        const value = row[col.key];
                        const label = `${col.label} (row ${index + 1})`;
                        if (col.kind === 'checkbox') {
                          return (
                            <td key={col.key} style={{ textAlign: 'center' }}>
                              <input type="checkbox" checked={Boolean(value)} disabled={readOnly} aria-label={label} onChange={e => update(index, col.key, e.target.checked)} />
                            </td>
                          );
                        }
                        if (col.kind === 'select') {
                          const options = typeof col.options === 'function' ? col.options(row) : col.options ?? [];
                          return (
                            <td key={col.key}>
                              <SelectInput value={String(value ?? '')} options={options} disabled={readOnly} ariaLabel={label} onChange={v => update(index, col.key, v)} />
                            </td>
                          );
                        }
                        if (col.kind === 'tags') {
                          return (
                            <td key={col.key}>
                              <CommitInput
                                value={Array.isArray(value) ? value.join(', ') : ''}
                                placeholder={col.placeholder}
                                mono={col.mono}
                                disabled={readOnly}
                                ariaLabel={label}
                                onCommit={text => update(index, col.key, parseTags(text))}
                              />
                            </td>
                          );
                        }
                        if (col.kind === 'number') {
                          return (
                            <td key={col.key}>
                              <CommitInput
                                type="number"
                                value={String(value ?? '')}
                                disabled={readOnly}
                                ariaLabel={label}
                                onCommit={text => update(index, col.key, Number.isFinite(Number(text)) ? Math.trunc(Number(text)) : 0)}
                              />
                            </td>
                          );
                        }
                        return (
                          <td key={col.key}>
                            <CommitInput
                              value={value === null || value === undefined ? '' : String(value)}
                              placeholder={col.placeholder}
                              mono={col.mono}
                              disabled={readOnly}
                              ariaLabel={label}
                              onCommit={text => update(index, col.key, text)}
                            />
                          </td>
                        );
                      })}
                      <td>
                        <button type="button" className="cw-icon-btn" disabled={readOnly} onClick={() => onChange(rows.filter((_, i) => i !== index))} aria-label={`Delete row ${index + 1}`}>
                          <DeleteRegular />
                        </button>
                      </td>
                    </tr>
                    {error && (
                      <tr className="cw-grid-row-error">
                        <td colSpan={columns.length + (allowReorder ? 2 : 1)} className="cw-grid-error-text">{error}</td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Button size="small" icon={<AddRegular />} disabled={readOnly} onClick={() => onChange([...rows, makeRow()])} style={{ marginTop: 8 }}>
        {addLabel}
      </Button>
    </div>
  );
}

export function Field({
  label,
  help,
  children,
  width
}: {
  label: string;
  help?: string;
  children: React.ReactNode;
  width?: number | string;
}) {
  return (
    <label className="cw-field" style={{ flex: width ? `0 1 ${typeof width === 'number' ? `${width}px` : width}` : '1 1 200px' }}>
      <span className="cw-field-label">{label}</span>
      {children}
      {help && <span className="cw-field-help">{help}</span>}
    </label>
  );
}

/** An ordered list the user rearranges with up / down buttons. Optional items can be switched off. */
export function OrderList({
  items,
  labels,
  optional = [],
  available,
  onChange,
  readOnly
}: {
  items: string[];
  labels: Record<string, string>;
  optional?: string[];
  available: string[];
  onChange: (items: string[]) => void;
  readOnly?: boolean;
}) {
  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };
  const missing = available.filter(a => !items.includes(a));
  return (
    <div>
      <ol className="cw-order-list">
        {items.map((item, index) => (
          <li key={item}>
            <span className="cw-order-num">{index + 1}</span>
            <span style={{ flex: 1 }}>{labels[item] ?? item}</span>
            <button type="button" className="cw-icon-btn" disabled={readOnly || index === 0} onClick={() => move(index, -1)} aria-label={`Move ${item} earlier`}><ArrowUpRegular /></button>
            <button type="button" className="cw-icon-btn" disabled={readOnly || index === items.length - 1} onClick={() => move(index, 1)} aria-label={`Move ${item} later`}><ArrowDownRegular /></button>
            {optional.includes(item) && (
              <button type="button" className="cw-icon-btn" disabled={readOnly} onClick={() => onChange(items.filter(i => i !== item))} aria-label={`Remove ${item}`}><DeleteRegular /></button>
            )}
          </li>
        ))}
      </ol>
      {missing.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
          {missing.map(item => (
            <Button key={item} size="small" icon={<AddRegular />} disabled={readOnly} onClick={() => onChange([...items, item])}>
              {labels[item] ?? item}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

export function SectionTitle({ children, sub }: { children: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <Text weight="semibold" size={400} style={{ display: 'block' }}>{children}</Text>
      {sub && <Text size={200} className="cw-help" style={{ display: 'block', marginTop: 2 }}>{sub}</Text>}
    </div>
  );
}
