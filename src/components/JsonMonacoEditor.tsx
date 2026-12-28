'use client';

import React, { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { Badge, Button, Text } from '@fluentui/react-components';
import { CheckmarkCircleRegular, ErrorCircleRegular, SaveRegular } from '@fluentui/react-icons';
import { useAppContext } from './FluentProviders';
import type { JsonDomain } from './types';

const MonacoEditor = dynamic(() => import('@monaco-editor/react'), { ssr: false });

type ValidationError = {
  path: string;
  message: string;
  line: number;
  column: number;
};

const DOMAIN_SCHEMAS: Record<JsonDomain, object> = {
  grammar: {
    type: 'object',
    required: ['wordOrder', 'affixSlots', 'agreementRules'],
    properties: {
      wordOrder: { type: 'array', items: { type: 'string' } },
      affixSlots: { type: 'array', items: { type: 'string' } },
      agreementRules: {
        type: 'array',
        items: {
          type: 'object',
          required: ['feature', 'targets'],
          properties: {
            feature: { type: 'string' },
            targets: { type: 'array', items: { type: 'string' } }
          }
        }
      },
      modifiers: {
        type: 'object',
        properties: {
          adverbPosition: { enum: ['after_verb', 'before_verb', 'clause_final'] },
          adjectivePosition: { enum: ['after_noun', 'before_noun'] }
        }
      },
      articles: {
        type: 'object',
        properties: {
          definite: { type: ['string', 'null'] },
          indefinite: { type: ['string', 'null'] },
          position: { enum: ['before_noun', 'after_noun'] }
        }
      },
      moodCopulas: {
        type: 'object',
        properties: {
          position: { enum: ['after_subject', 'clause_initial', 'clause_final'] },
          declarative: { type: ['string', 'null'] },
          interrogative: { type: ['string', 'null'] },
          subjunctive: { type: ['string', 'null'] }
        }
      },
      degree: {
        type: 'object',
        properties: {
          comparativePrefix: { type: 'string' },
          superlativePrefix: { type: 'string' }
        }
      }
    }
  },
  lexicon: {
    type: 'array',
    items: {
      type: 'object',
      required: ['gloss', 'phonemic'],
      properties: {
        gloss: { type: 'string', minLength: 1 },
        phonemic: { type: 'string', minLength: 1 },
        scriptForm: { type: ['string', 'null'] },
        pos: { type: 'string' },
        isOverride: { type: 'boolean' },
        source: { type: 'string' },
        notes: { type: ['string', 'null'] }
      }
    }
  },
  orthoRules: {
    type: 'array',
    items: {
      type: 'object',
      required: ['phonemicSeq', 'scriptSeq'],
      properties: {
        phonemicSeq: { type: 'string', minLength: 1 },
        scriptSeq: { type: 'string', minLength: 1 },
        contextLeft: { type: ['string', 'null'] },
        contextRight: { type: ['string', 'null'] },
        priority: { type: 'integer' },
        direction: { enum: ['encode', 'decode', 'both'] },
        glyphUrl: { type: ['string', 'null'] }
      }
    }
  },
  cypherRules: {
    type: 'array',
    items: {
      type: 'object',
      required: ['ruleType'],
      properties: {
        ruleType: { enum: ['char_map', 'prefix', 'suffix', 'sound_change'] },
        pattern: { type: 'string' },
        replacement: { type: 'string' },
        priority: { type: 'integer' },
        enabled: { type: 'boolean' },
        notes: { type: ['string', 'null'] }
      }
    }
  },
  corpus: {
    type: 'array',
    items: {
      type: 'object',
      required: ['english'],
      properties: {
        english: { type: 'string', minLength: 1 },
        phonemic: { type: ['string', 'null'] },
        rawScript: { type: ['string', 'null'] },
        interlinearGloss: { type: ['string', 'null'] },
        needsReview: { type: 'boolean' },
        reviewReason: { type: ['string', 'null'] }
      }
    }
  }
};

export function JsonMonacoEditor({
  domain,
  value,
  onChange,
  onApply,
  height = '380px',
  readOnly = false,
  applyLabel = 'Apply JSON to Database'
}: {
  domain: JsonDomain;
  value: string;
  onChange: (next: string) => void;
  onApply?: (content: string) => Promise<void> | void;
  height?: string;
  readOnly?: boolean;
  applyLabel?: string;
}) {
  const { themeMode } = useAppContext();
  const [valid, setValid] = useState(true);
  const [count, setCount] = useState<number>(0);
  const [errors, setErrors] = useState<ValidationError[]>([]);
  const [validating, setValidating] = useState(false);
  const [applying, setApplying] = useState(false);
  const monacoRef = useRef<any>(null);
  const editorRef = useRef<any>(null);

  // Configure local Monaco loader path once on client
  useEffect(() => {
    import('@monaco-editor/react').then(({ loader }) => {
      loader.config({ paths: { vs: '/monaco/vs' } });
    }).catch(() => {});
  }, []);

  // Register JSON Schema for active domain
  const configureSchemas = (monaco: any) => {
    monaco.languages.json.jsonDefaults.setDiagnosticsOptions({
      validate: true,
      allowComments: false,
      schemas: Object.entries(DOMAIN_SCHEMAS).map(([key, schema]) => ({
        uri: `https://conlang-workbench.local/schemas/${key}.json`,
        fileMatch: [`*${key}.json`],
        schema
      }))
    });
  };

  // Live Zod + regex validation via API
  useEffect(() => {
    const timer = setTimeout(async () => {
      setValidating(true);
      try {
        const res = await fetch('/api/validate-json', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ domain, content: value })
        });
        const data = await res.json();
        setValid(Boolean(data.valid));
        setCount(Number(data.count ?? 0));
        const nextErrors: ValidationError[] = Array.isArray(data.errors) ? data.errors : [];
        setErrors(nextErrors);

        const monaco = monacoRef.current;
        const editor = editorRef.current;
        const model = editor?.getModel?.();
        if (monaco && model) {
          monaco.editor.setModelMarkers(
            model,
            'conlang-zod',
            nextErrors.map(e => ({
              severity: monaco.MarkerSeverity.Error,
              message: `${e.path}: ${e.message}`,
              startLineNumber: Math.max(1, e.line || 1),
              startColumn: Math.max(1, e.column || 1),
              endLineNumber: Math.max(1, e.line || 1),
              endColumn: Math.max(2, (e.column || 1) + 1)
            }))
          );
        }
      } catch {
        // leave previous state
      } finally {
        setValidating(false);
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [domain, value]);

  const jumpToError = (err: ValidationError) => {
    const ed = editorRef.current;
    if (!ed) return;
    ed.revealLineInCenter(Math.max(1, err.line || 1));
    ed.setPosition({ lineNumber: Math.max(1, err.line || 1), column: Math.max(1, err.column || 1) });
    ed.focus();
  };

  const handleApply = async () => {
    if (!onApply || !valid || readOnly) return;
    setApplying(true);
    try {
      await onApply(value);
    } finally {
      setApplying(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {valid ? (
            <Badge appearance="tint" color="success" icon={<CheckmarkCircleRegular />}>
              {validating ? 'Checking...' : `Valid JSON (${count} ${count === 1 ? 'record' : 'records'})`}
            </Badge>
          ) : (
            <Badge appearance="tint" color="danger" icon={<ErrorCircleRegular />}>
              {errors.length} validation error{errors.length === 1 ? '' : 's'}
            </Badge>
          )}
        </div>
        {onApply && !readOnly && (
          <Button
            appearance="primary"
            size="small"
            icon={<SaveRegular />}
            disabled={!valid || validating || applying}
            onClick={handleApply}
          >
            {applying ? 'Applying...' : applyLabel}
          </Button>
        )}
      </div>

      <div style={{ border: '1px solid var(--colorNeutralStroke1)', borderRadius: 6, overflow: 'hidden' }}>
        <MonacoEditor
          height={height}
          defaultLanguage="json"
          path={`conlang-${domain}.json`}
          value={value}
          theme={themeMode === 'dark' ? 'vs-dark' : 'vs'}
          onChange={next => onChange(next ?? '')}
          onMount={(editor, monaco) => {
            editorRef.current = editor;
            monacoRef.current = monaco;
            configureSchemas(monaco);
          }}
          options={{
            readOnly,
            minimap: { enabled: false },
            fontSize: 13,
            tabSize: 2,
            automaticLayout: true,
            scrollBeyondLastLine: false,
            formatOnPaste: true
          }}
        />
      </div>

      {errors.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 150, overflowY: 'auto' }}>
          {errors.slice(0, 20).map((err, i) => (
            <Button
              key={i}
              appearance="subtle"
              size="small"
              onClick={() => jumpToError(err)}
              style={{ justifyContent: 'flex-start', color: 'var(--colorPaletteRedForeground1)', textAlign: 'left' }}
            >
              <Text size={200} className="cw-mono">
                L{err.line}:C{err.column} [{err.path}] — {err.message}
              </Text>
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
