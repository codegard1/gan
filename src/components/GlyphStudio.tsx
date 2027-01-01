'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button, Card, Switch, Text } from '@fluentui/react-components';
import {
  AddRegular,
  ArrowDownloadRegular,
  ArrowUndoRegular,
  DeleteRegular,
  ImageRegular,
  SaveRegular
} from '@fluentui/react-icons';
import {
  buildGlyphSvg,
  fitToBox,
  GLYPH_BOX,
  nextPrivateUseChar,
  outlineToPath,
  pointsToPath,
  simplifyStroke,
  svgToDataUri,
  traceImage,
  type FitMode,
  type Point,
  type TraceResult
} from '../core/glyph-trace.js';
import type { Phoneme } from '../core/types.js';
import { CommitInput, Field, SectionTitle, SelectInput } from './forms';
import type { OrthoRuleRow } from './types';

export type GlyphSaveArgs = {
  ruleId: number | null;
  phonemicSeq: string;
  scriptSeq: string;
  glyphUrl: string | null;
};

type Target =
  | { kind: 'rule'; id: number }
  | { kind: 'new'; phonemicSeq: string; scriptSeq: string };

type Crop = { x: number; y: number; w: number; h: number };
type Mode = 'trace' | 'draw';

const GLYPH_URL_LIMIT = 120_000;
const WORK_SIZE = 360;

function isPrivateUse(text: string): boolean {
  const cp = text.codePointAt(0) ?? 0;
  return cp >= 0xe000 && cp <= 0xf8ff;
}

export function GlyphStudio({
  orthoRules,
  phonemes,
  readOnly,
  onSave
}: {
  orthoRules: OrthoRuleRow[];
  phonemes: Phoneme[];
  readOnly: boolean;
  onSave: (args: GlyphSaveArgs) => Promise<boolean>;
}) {
  const [target, setTarget] = useState<Target | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [crop, setCrop] = useState<Crop | null>(null);
  const [mode, setMode] = useState<Mode>('trace');

  const [autoThreshold, setAutoThreshold] = useState(true);
  const [threshold, setThreshold] = useState(128);
  const [smooth, setSmooth] = useState(3);
  const [despeckle, setDespeckle] = useState(3);
  const [flatten, setFlatten] = useState(true);
  const [invert, setInvert] = useState(false);
  const [fitMode, setFitMode] = useState<FitMode>('fit_ink');
  const [showPhoto, setShowPhoto] = useState(true);

  const [strokes, setStrokes] = useState<Point[][]>([]);
  const [liveStroke, setLiveStroke] = useState<Point[] | null>(null);
  const [penWidth, setPenWidth] = useState(8);
  const [saving, setSaving] = useState(false);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const photoRef = useRef<HTMLImageElement | null>(null);
  const dragStart = useRef<Point | null>(null);
  const drawRef = useRef<SVGSVGElement | null>(null);
  const drawing = useRef<Point[] | null>(null);

  /* ---------- letters ---------- */

  const uncovered = useMemo(() => {
    const covered = new Set(orthoRules.map(r => r.phonemicSeq));
    return phonemes.filter(p => p.symbol.trim() && !covered.has(p.symbol));
  }, [orthoRules, phonemes]);

  const targetRule = target?.kind === 'rule' ? orthoRules.find(r => r.id === target.id) ?? null : null;
  const freshScriptChar = useCallback(
    () => nextPrivateUseChar(orthoRules.map(r => r.scriptSeq)),
    [orthoRules]
  );

  /* ---------- photo ---------- */

  const loadFile = useCallback((file: File | Blob | undefined | null) => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setImage(img);
      setCrop(null);
      setImageError(null);
      setStrokes([]);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setImageError('That file could not be read as an image. Try a JPEG or PNG (on an iPhone, choose “Most Compatible” or take a screenshot of the photo).');
    };
    img.src = url;
  }, []);

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const item = Array.from(event.clipboardData?.items ?? []).find(i => i.type.startsWith('image/'));
      if (item) loadFile(item.getAsFile());
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [loadFile]);

  const activeCrop: Crop | null = useMemo(() => {
    if (!image) return null;
    if (crop && crop.w >= 8 && crop.h >= 8) return crop;
    return { x: 0, y: 0, w: image.naturalWidth, h: image.naturalHeight };
  }, [image, crop]);

  const toImagePoint = (event: React.PointerEvent): Point | null => {
    const el = photoRef.current;
    if (!el || !image) return null;
    const rect = el.getBoundingClientRect();
    const scale = image.naturalWidth / rect.width;
    return {
      x: Math.max(0, Math.min(image.naturalWidth, (event.clientX - rect.left) * scale)),
      y: Math.max(0, Math.min(image.naturalHeight, (event.clientY - rect.top) * scale))
    };
  };

  /* ---------- trace ---------- */

  const work = useMemo(() => {
    if (!image || !activeCrop || typeof document === 'undefined') return null;
    const scale = Math.min(4, WORK_SIZE / Math.max(activeCrop.w, activeCrop.h));
    const width = Math.max(2, Math.round(activeCrop.w * scale));
    const height = Math.max(2, Math.round(activeCrop.h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, activeCrop.x, activeCrop.y, activeCrop.w, activeCrop.h, 0, 0, width, height);
    return { width, height, pixels: ctx.getImageData(0, 0, width, height).data, preview: canvas.toDataURL('image/jpeg', 0.8) };
  }, [image, activeCrop]);

  const trace: TraceResult | null = useMemo(() => {
    if (!work) return null;
    return traceImage(work.pixels, work.width, work.height, {
      threshold: autoThreshold ? 'auto' : threshold,
      flatten,
      invert,
      simplify: 0.5 + smooth * 0.35,
      blur: smooth >= 7 ? 2 : smooth >= 2 ? 1 : 0,
      minAreaFraction: despeckle * 0.0004
    });
  }, [work, autoThreshold, threshold, flatten, invert, smooth, despeckle]);

  const outlinePath = useMemo(() => (trace ? outlineToPath(trace, fitMode) : ''), [trace, fitMode]);

  /** Where the photo sits inside the letter box, so that drawing lines up with it. */
  const photoPlacement = useMemo(() => {
    if (!trace || !work) return null;
    const map = fitToBox(trace, fitMode);
    const a = map({ x: 0, y: 0 });
    const b = map({ x: work.width, y: work.height });
    return { x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y };
  }, [trace, work, fitMode]);

  /* ---------- drawing ---------- */

  const toBoxPoint = (event: React.PointerEvent): Point | null => {
    const el = drawRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(GLYPH_BOX, ((event.clientX - rect.left) / rect.width) * GLYPH_BOX)),
      y: Math.max(0, Math.min(GLYPH_BOX, ((event.clientY - rect.top) / rect.height) * GLYPH_BOX))
    };
  };

  const strokePaths = useMemo(
    () => strokes.map(s => {
      const pts = simplifyStroke(s, 0.6);
      return pts.length === 1 ? `M${pts[0].x} ${pts[0].y}l0.01 0` : pointsToPath(pts, false, Math.PI / 2.5);
    }),
    [strokes]
  );

  /* ---------- result ---------- */

  const hasShape = mode === 'trace' ? outlinePath.length > 0 : strokes.length > 0;
  const svg = useMemo(() => {
    if (!hasShape) return null;
    return mode === 'trace'
      ? buildGlyphSvg({ outlinePath })
      : buildGlyphSvg({ strokes, strokeWidth: penWidth });
  }, [hasShape, mode, outlinePath, strokes, penWidth]);
  const dataUri = useMemo(() => (svg ? svgToDataUri(svg) : null), [svg]);
  const tooLarge = Boolean(dataUri && dataUri.length > GLYPH_URL_LIMIT);

  const phonemicSeq = target?.kind === 'rule' ? targetRule?.phonemicSeq ?? '' : target?.phonemicSeq ?? '';
  const scriptSeq = target?.kind === 'rule' ? targetRule?.scriptSeq ?? '' : target?.scriptSeq ?? '';
  const canSave = !readOnly && !saving && Boolean(dataUri) && !tooLarge && Boolean(target) && phonemicSeq.trim().length > 0 && scriptSeq.length > 0;

  const save = async (glyphUrl: string | null) => {
    if (!target) return;
    setSaving(true);
    try {
      const ok = await onSave({
        ruleId: target.kind === 'rule' ? target.id : null,
        phonemicSeq: phonemicSeq.trim(),
        scriptSeq,
        glyphUrl
      });
      if (ok && glyphUrl) {
        // Keep the photo and crop: the next letter is usually on the same sheet.
        setStrokes([]);
        setTarget(null);
      }
    } finally {
      setSaving(false);
    }
  };

  const download = () => {
    if (!svg) return;
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${(phonemicSeq || 'letter').replace(/[^\w-]+/g, '_')}.svg`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const cropStyle = (() => {
    if (!image || !crop || crop.w < 2 || crop.h < 2) return null;
    return {
      left: `${(crop.x / image.naturalWidth) * 100}%`,
      top: `${(crop.y / image.naturalHeight) * 100}%`,
      width: `${(crop.w / image.naturalWidth) * 100}%`,
      height: `${(crop.h / image.naturalHeight) * 100}%`
    };
  })();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Card>
        <SectionTitle sub="Pick the letter you want to give a shape. Letters come from your orthography rules; sounds from the inventory that have no letter yet are listed too.">
          Letters
        </SectionTitle>
        <div className="cw-letter-grid">
          {orthoRules.map(rule => {
            const selected = target?.kind === 'rule' && target.id === rule.id;
            return (
              <button
                key={rule.id}
                type="button"
                className={`cw-letter-tile${selected ? ' cw-letter-tile-selected' : ''}`}
                onClick={() => setTarget({ kind: 'rule', id: rule.id })}
                title={rule.glyphUrl ? 'Has a shape. Select to replace it.' : 'No shape yet'}
              >
                <span className="cw-letter-face">
                  {rule.glyphUrl
                    ? <img src={rule.glyphUrl} alt="" width={34} height={34} className="cw-glyph-img" />
                    : <span className="cw-muted">{isPrivateUse(rule.scriptSeq) ? '?' : rule.scriptSeq}</span>}
                </span>
                <span className="cw-letter-name">{rule.phonemicSeq}</span>
              </button>
            );
          })}
          {uncovered.map(p => {
            const selected = target?.kind === 'new' && target.phonemicSeq === p.symbol;
            return (
              <button
                key={`ph-${p.symbol}`}
                type="button"
                className={`cw-letter-tile cw-letter-tile-missing${selected ? ' cw-letter-tile-selected' : ''}`}
                onClick={() => setTarget({ kind: 'new', phonemicSeq: p.symbol, scriptSeq: freshScriptChar() })}
                title="This sound has no letter yet"
              >
                <span className="cw-letter-face cw-muted">+</span>
                <span className="cw-letter-name">{p.symbol}</span>
              </button>
            );
          })}
          <button
            type="button"
            className={`cw-letter-tile cw-letter-tile-missing${target?.kind === 'new' && !uncovered.some(p => p.symbol === target.phonemicSeq) ? ' cw-letter-tile-selected' : ''}`}
            onClick={() => setTarget({ kind: 'new', phonemicSeq: '', scriptSeq: freshScriptChar() })}
          >
            <span className="cw-letter-face"><AddRegular /></span>
            <span className="cw-letter-name">New</span>
          </button>
        </div>
      </Card>

      <div className="cw-glyph-workspace">
        <Card>
          <SectionTitle sub="A photo or scan of your handwriting. One letter, or a whole sheet: drag a box around the letter you want. Dark pen on plain paper works best. You can also paste an image.">
            1. Photo
          </SectionTitle>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={e => { loadFile(e.target.files?.[0]); e.target.value = ''; }}
          />
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
            <Button icon={<ImageRegular />} onClick={() => fileRef.current?.click()}>{image ? 'Choose another photo' : 'Choose a photo'}</Button>
            {image && crop && <Button size="small" appearance="subtle" onClick={() => setCrop(null)}>Use the whole photo</Button>}
          </div>
          {imageError && <Text size={200} style={{ color: 'var(--colorPaletteRedForeground1)', display: 'block' }}>{imageError}</Text>}
          {image ? (
            <div
              className="cw-photo-frame"
              onPointerDown={e => {
                const p = toImagePoint(e);
                if (!p) return;
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                dragStart.current = p;
                setCrop({ x: p.x, y: p.y, w: 0, h: 0 });
              }}
              onPointerMove={e => {
                const start = dragStart.current;
                const p = toImagePoint(e);
                if (!start || !p) return;
                setCrop({ x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) });
              }}
              onPointerUp={() => {
                dragStart.current = null;
                setCrop(c => (c && c.w >= 8 && c.h >= 8 ? c : null));
                setStrokes([]);
              }}
            >
              <img ref={photoRef} src={image.src} alt="Your photo" draggable={false} />
              {cropStyle && <div className="cw-photo-crop" style={cropStyle} />}
            </div>
          ) : (
            <button type="button" className="cw-photo-empty" onClick={() => fileRef.current?.click()}>
              No photo yet. You can still draw a letter freehand on the right.
            </button>
          )}
        </Card>

        <Card>
          <SectionTitle sub="Trace turns the ink in the photo into an outline. Redraw lets you draw the letter again over the photo with a pen of fixed width, which gives every letter the same line weight.">
            2. Shape
          </SectionTitle>
          <div className="cw-segmented" role="tablist" aria-label="How to make the shape">
            <button type="button" role="tab" aria-selected={mode === 'trace'} className={mode === 'trace' ? 'cw-segmented-on' : ''} onClick={() => setMode('trace')}>Trace the photo</button>
            <button type="button" role="tab" aria-selected={mode === 'draw'} className={mode === 'draw' ? 'cw-segmented-on' : ''} onClick={() => setMode('draw')}>Redraw by hand</button>
          </div>

          <div className="cw-glyph-editor">
            <svg
              ref={drawRef}
              viewBox={`0 0 ${GLYPH_BOX} ${GLYPH_BOX}`}
              className={`cw-glyph-canvas${mode === 'draw' ? ' cw-glyph-canvas-draw' : ''}`}
              role="img"
              aria-label="Letter shape editor"
              onPointerDown={e => {
                if (mode !== 'draw') return;
                const p = toBoxPoint(e);
                if (!p) return;
                (e.currentTarget as Element).setPointerCapture(e.pointerId);
                drawing.current = [p];
                setLiveStroke([p]);
              }}
              onPointerMove={e => {
                if (mode !== 'draw' || !drawing.current) return;
                const p = toBoxPoint(e);
                if (!p) return;
                const last = drawing.current[drawing.current.length - 1];
                if (Math.hypot(p.x - last.x, p.y - last.y) < 0.4) return;
                drawing.current = [...drawing.current, p];
                setLiveStroke(drawing.current);
              }}
              onPointerUp={() => {
                if (!drawing.current) return;
                const finished = drawing.current;
                drawing.current = null;
                setLiveStroke(null);
                setStrokes(prev => [...prev, finished]);
              }}
            >
              <rect x="0" y="0" width={GLYPH_BOX} height={GLYPH_BOX} fill="#fff" />
              {work && photoPlacement && showPhoto && (
                <image
                  href={work.preview}
                  x={photoPlacement.x}
                  y={photoPlacement.y}
                  width={photoPlacement.width}
                  height={photoPlacement.height}
                  opacity={mode === 'draw' ? 0.45 : 0.3}
                  preserveAspectRatio="none"
                />
              )}
              <rect x="8" y="8" width={GLYPH_BOX - 16} height={GLYPH_BOX - 16} fill="none" stroke="#2563eb" strokeWidth="0.3" strokeDasharray="1.5 1.5" opacity="0.6" />
              {mode === 'trace' && outlinePath && <path d={outlinePath} fill="#111" fillRule="evenodd" opacity={showPhoto ? 0.82 : 1} />}
              {mode === 'draw' && (
                <g fill="none" stroke="#111" strokeWidth={penWidth} strokeLinecap="round" strokeLinejoin="round">
                  {strokePaths.map((d, i) => <path key={i} d={d} />)}
                  {liveStroke && <path d={liveStroke.length === 1 ? `M${liveStroke[0].x} ${liveStroke[0].y}l0.01 0` : `M${liveStroke.map(p => `${p.x} ${p.y}`).join('L')}`} />}
                </g>
              )}
            </svg>

            <div className="cw-glyph-controls">
              {mode === 'trace' ? (
                <>
                  {!image && <Text size={200} className="cw-muted">Choose a photo first, or switch to “Redraw by hand”.</Text>}
                  <label className="cw-slider">
                    <span>
                      What counts as ink
                      <label style={{ float: 'right', fontWeight: 400 }}>
                        <input type="checkbox" checked={autoThreshold} onChange={e => { setAutoThreshold(e.target.checked); if (!e.target.checked && trace) setThreshold(trace.threshold); }} /> automatic
                      </label>
                    </span>
                    <input type="range" min={20} max={240} value={autoThreshold ? trace?.threshold ?? 128 : threshold} disabled={autoThreshold || !image} onChange={e => setThreshold(Number(e.target.value))} aria-label="Ink cutoff" />
                    <small>Left: only the darkest marks. Right: fainter marks too.</small>
                  </label>
                  <label className="cw-slider">
                    <span>Smoothing</span>
                    <input type="range" min={0} max={10} value={smooth} disabled={!image} onChange={e => setSmooth(Number(e.target.value))} aria-label="Smoothing" />
                    <small>Higher removes pen wobble; lower keeps fine detail.</small>
                  </label>
                  <label className="cw-slider">
                    <span>Ignore specks</span>
                    <input type="range" min={0} max={20} value={despeckle} disabled={!image} onChange={e => setDespeckle(Number(e.target.value))} aria-label="Ignore specks" />
                    <small>Raise if dust or paper texture shows up; lower if dots of the letter vanish.</small>
                  </label>
                  <Switch checked={flatten} onChange={(_, d) => setFlatten(d.checked)} label="Even out shadows and lighting" />
                  <Switch checked={invert} onChange={(_, d) => setInvert(d.checked)} label="Light ink on a dark background" />
                </>
              ) : (
                <>
                  <label className="cw-slider">
                    <span>Pen width</span>
                    <input type="range" min={2} max={20} value={penWidth} onChange={e => setPenWidth(Number(e.target.value))} aria-label="Pen width" />
                    <small>Keep the same width for every letter so the script looks even.</small>
                  </label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <Button size="small" icon={<ArrowUndoRegular />} disabled={strokes.length === 0} onClick={() => setStrokes(s => s.slice(0, -1))}>Undo stroke</Button>
                    <Button size="small" icon={<DeleteRegular />} disabled={strokes.length === 0} onClick={() => setStrokes([])}>Clear</Button>
                  </div>
                  <Text size={200} className="cw-muted">Draw with the mouse, a pen, or a finger. Each stroke is smoothed when you lift.</Text>
                </>
              )}
              {image && (
                <>
<div><Field label="Size in the letter box" help="“Keep” preserves each letter's size and position relative to the box you dragged, which matters for tall or hanging letters.">
                    <SelectInput
                      value={fitMode}
                      onChange={v => { setFitMode(v as FitMode); setStrokes([]); }}
                      options={[
                        { value: 'fit_ink', label: 'Fill the box' },
                        { value: 'keep_frame', label: 'Keep size and position from my crop' }
                      ]}
                    />
                  </Field></div>
                  <Switch checked={showPhoto} onChange={(_, d) => setShowPhoto(d.checked)} label="Show the photo underneath" />
                </>
              )}
            </div>
          </div>
        </Card>
      </div>

      <Card>
        <SectionTitle sub="How the shape looks at reading sizes, and where it is stored.">3. Check and save</SectionTitle>
        <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <div>
            <div className="cw-glyph-swatch">
              {dataUri ? [16, 24, 40, 72].map(size => <img key={size} src={dataUri} alt="" width={size} height={size} />) : <Text size={200} className="cw-muted">Nothing to show yet.</Text>}
            </div>
            <div className="cw-glyph-swatch cw-glyph-swatch-dark">
              {dataUri && [16, 24, 40, 72].map(size => <img key={size} src={dataUri} alt="" width={size} height={size} />)}
            </div>
            {dataUri && (
              <Text size={100} className="cw-muted" style={{ display: 'block', marginTop: 4 }}>
                {(dataUri.length / 1024).toFixed(1)} KB
                {tooLarge && <span style={{ color: 'var(--colorPaletteRedForeground1)' }}> : too detailed to store. Raise Smoothing or Ignore specks.</span>}
              </Text>
            )}
          </div>

          <div style={{ flex: '1 1 320px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            {!target && <Text size={300}>Pick a letter at the top to say which one this shape is for.</Text>}
            {target?.kind === 'rule' && targetRule && (
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <Text size={300}>Shape for the letter that writes <strong className="cw-mono">{targetRule.phonemicSeq}</strong></Text>
                {targetRule.glyphUrl && (
                  <>
                    <Badge appearance="outline">current:</Badge>
                    <img src={targetRule.glyphUrl} alt="current shape" width={28} height={28} className="cw-glyph-img" />
                    {!readOnly && <Button size="small" appearance="subtle" disabled={saving} onClick={() => save(null)}>Remove shape</Button>}
                  </>
                )}
              </div>
            )}
            {target?.kind === 'new' && (
              <div className="cw-field-row">
                <Field label="Sound(s) this letter writes" help="As you type it in the lexicon, e.g. ts" width={220}>
                  <CommitInput mono value={target.phonemicSeq} onCommit={v => setTarget({ ...target, phonemicSeq: v })} ariaLabel="Sound this letter writes" />
                </Field>
                <Field label="Stand-in character" help="Stored in text wherever the letter occurs. The automatic choice is an invisible placeholder; use a Unicode look-alike if you prefer one." width={220}>
                  <CommitInput
                    mono
                    value={isPrivateUse(target.scriptSeq) ? '' : target.scriptSeq}
                    placeholder="automatic"
                    onCommit={v => setTarget({ ...target, scriptSeq: v || freshScriptChar() })}
                    ariaLabel="Stand-in character"
                  />
                </Field>
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <Button appearance="primary" icon={<SaveRegular />} disabled={!canSave} onClick={() => dataUri && save(dataUri)}>
                {readOnly ? 'Sign in to save' : target?.kind === 'new' ? 'Add letter with this shape' : 'Save shape'}
              </Button>
              <Button icon={<ArrowDownloadRegular />} disabled={!svg} onClick={download}>Download SVG</Button>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}
