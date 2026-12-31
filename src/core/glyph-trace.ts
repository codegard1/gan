/**
 * Turns a photo or scan of a handwritten letter into a clean vector shape.
 * Pure functions over pixel arrays, so they run in the browser and in tests.
 *
 * Pipeline: greyscale → even out lighting → threshold → outline → drop specks →
 * simplify → smooth curves → scale into a 100 × 100 letter box.
 */

export type Point = { x: number; y: number };

export type TraceOptions = {
  /** 0–255, or 'auto' to pick the split between paper and ink automatically. */
  threshold: number | 'auto';
  /** Compensate for shadows and uneven lighting in photos. */
  flatten: boolean;
  /** Light ink on a dark background. */
  invert: boolean;
  /** Outline tolerance in pixels. Higher = fewer points, smoother shape. */
  simplify: number;
  /** Ignore blobs smaller than this fraction of the image area (dust, paper texture). */
  minAreaFraction: number;
  /** Pre-blur radius in pixels, to remove pen wobble and paper grain. */
  blur: number;
};

export const DEFAULT_TRACE_OPTIONS: TraceOptions = {
  threshold: 'auto',
  flatten: true,
  invert: false,
  simplify: 1.2,
  minAreaFraction: 0.0008,
  blur: 1
};

export type TraceResult = {
  /** Closed outlines in source-pixel coordinates. Holes run the opposite way round. */
  contours: Point[][];
  threshold: number;
  /** Bounding box of the ink, in source pixels. Null when nothing was found. */
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
  width: number;
  height: number;
};

export function toGray(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Float32Array {
  const gray = new Float32Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    const alpha = rgba[p + 3] / 255;
    const lum = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
    // Transparent pixels count as white paper.
    gray[i] = lum * alpha + 255 * (1 - alpha);
  }
  return gray;
}

/** Box blur using a summed-area table. */
export function boxBlur(src: Float32Array, width: number, height: number, radius: number): Float32Array {
  if (radius < 1) return src;
  const r = Math.round(radius);
  const sat = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += src[y * width + x];
      sat[(y + 1) * (width + 1) + (x + 1)] = sat[y * (width + 1) + (x + 1)] + row;
    }
  }
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(height, y + r + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(width, x + r + 1);
      const sum = sat[y1 * (width + 1) + x1] - sat[y0 * (width + 1) + x1] - sat[y1 * (width + 1) + x0] + sat[y0 * (width + 1) + x0];
      out[y * width + x] = sum / ((x1 - x0) * (y1 - y0));
    }
  }
  return out;
}

/** Divide by a heavily blurred copy so that shadows and paper tint become flat white. */
export function flattenLighting(gray: Float32Array, width: number, height: number): Float32Array {
  const radius = Math.max(8, Math.round(Math.max(width, height) / 6));
  const background = boxBlur(gray, width, height, radius);
  const out = new Float32Array(gray.length);
  for (let i = 0; i < gray.length; i++) {
    out[i] = Math.min(255, (gray[i] / Math.max(1, background[i])) * 235);
  }
  return out;
}

/** Otsu's method: the threshold that best separates two brightness groups. */
export function otsuThreshold(gray: Float32Array): number {
  const hist = new Array<number>(256).fill(0);
  for (let i = 0; i < gray.length; i++) hist[Math.max(0, Math.min(255, Math.round(gray[i])))] += 1;
  const total = gray.length;
  let sumAll = 0;
  for (let t = 0; t < 256; t++) sumAll += t * hist[t];
  let sumBelow = 0;
  let countBelow = 0;
  // Clean scans leave an empty gap between ink and paper where every cut is equally good;
  // take the middle of that plateau rather than its darkest edge.
  let first = 127;
  let last = 127;
  let bestVariance = -1;
  for (let t = 0; t < 256; t++) {
    countBelow += hist[t];
    if (countBelow === 0) continue;
    const countAbove = total - countBelow;
    if (countAbove === 0) break;
    sumBelow += t * hist[t];
    const meanBelow = sumBelow / countBelow;
    const meanAbove = (sumAll - sumBelow) / countAbove;
    const variance = countBelow * countAbove * (meanBelow - meanAbove) ** 2;
    if (variance > bestVariance * (1 + 1e-9)) {
      bestVariance = variance;
      first = t;
      last = t;
    } else if (variance >= bestVariance * (1 - 1e-9)) {
      last = t;
    }
  }
  return Math.round((first + last) / 2) + 1;
}

export function polygonArea(points: Point[]): number {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

/**
 * Follow the boundary between ink and paper along pixel edges.
 * Ink outlines and holes come out with opposite winding, so an even-odd or
 * non-zero fill both render holes correctly.
 */
export function traceContours(mask: Uint8Array, width: number, height: number): Point[][] {
  const ink = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && mask[y * width + x] === 1;
  const stride = width + 1;
  // Directed edges, clockwise around ink (y grows downwards).
  const fromX: number[] = [];
  const fromY: number[] = [];
  const toX: number[] = [];
  const toY: number[] = [];
  const outgoing = new Map<number, number[]>();
  const add = (x0: number, y0: number, x1: number, y1: number) => {
    const index = fromX.length;
    fromX.push(x0); fromY.push(y0); toX.push(x1); toY.push(y1);
    const key = y0 * stride + x0;
    const list = outgoing.get(key);
    if (list) list.push(index); else outgoing.set(key, [index]);
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (mask[y * width + x] !== 1) continue;
      if (!ink(x, y - 1)) add(x, y, x + 1, y);
      if (!ink(x + 1, y)) add(x + 1, y, x + 1, y + 1);
      if (!ink(x, y + 1)) add(x + 1, y + 1, x, y + 1);
      if (!ink(x - 1, y)) add(x, y + 1, x, y);
    }
  }

  const used = new Uint8Array(fromX.length);
  const contours: Point[][] = [];
  for (let start = 0; start < fromX.length; start++) {
    if (used[start]) continue;
    const points: Point[] = [];
    let edge = start;
    for (;;) {
      used[edge] = 1;
      points.push({ x: fromX[edge], y: fromY[edge] });
      const candidates = (outgoing.get(toY[edge] * stride + toX[edge]) ?? []).filter(e => !used[e]);
      if (candidates.length === 0) break;
      if (candidates.length === 1) {
        edge = candidates[0];
      } else {
        // Where two blobs touch only at a corner, keep them separate by always turning the same way.
        const dx = toX[edge] - fromX[edge];
        const dy = toY[edge] - fromY[edge];
        let best = candidates[0];
        let bestCross = -Infinity;
        for (const c of candidates) {
          const cross = dx * (toY[c] - fromY[c]) - dy * (toX[c] - fromX[c]);
          if (cross > bestCross) { bestCross = cross; best = c; }
        }
        edge = best;
      }
      if (edge === start) break;
    }
    if (points.length >= 4) contours.push(points);
  }
  return contours;
}

function perpendicularDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  return Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / length;
}

function simplifyOpen(points: Point[], tolerance: number): Point[] {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [first, last] = stack.pop()!;
    let maxDistance = 0;
    let index = -1;
    for (let i = first + 1; i < last; i++) {
      const d = perpendicularDistance(points[i], points[first], points[last]);
      if (d > maxDistance) { maxDistance = d; index = i; }
    }
    if (index !== -1 && maxDistance > tolerance) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  return points.filter((_, i) => keep[i] === 1);
}

/** Douglas–Peucker on a closed outline: split at the two farthest-apart points, simplify each half. */
export function simplifyClosed(points: Point[], tolerance: number): Point[] {
  if (points.length < 5 || tolerance <= 0) return points;
  let far = 0;
  let farDistance = -1;
  for (let i = 1; i < points.length; i++) {
    const d = Math.hypot(points[i].x - points[0].x, points[i].y - points[0].y);
    if (d > farDistance) { farDistance = d; far = i; }
  }
  const first = simplifyOpen(points.slice(0, far + 1), tolerance);
  const second = simplifyOpen([...points.slice(far), points[0]], tolerance);
  return [...first.slice(0, -1), ...second.slice(0, -1)];
}

export function simplifyStroke(points: Point[], tolerance: number): Point[] {
  return simplifyOpen(points, tolerance);
}

export function traceImage(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  options: Partial<TraceOptions> = {}
): TraceResult {
  const opts = { ...DEFAULT_TRACE_OPTIONS, ...options };
  let gray = toGray(rgba, width, height);
  if (opts.invert) {
    for (let i = 0; i < gray.length; i++) gray[i] = 255 - gray[i];
  }
  if (opts.flatten) gray = flattenLighting(gray, width, height);
  if (opts.blur >= 1) gray = boxBlur(gray, width, height, opts.blur);
  const threshold = opts.threshold === 'auto' ? otsuThreshold(gray) : opts.threshold;

  const mask = new Uint8Array(width * height);
  for (let i = 0; i < gray.length; i++) mask[i] = gray[i] < threshold ? 1 : 0;

  const minArea = Math.max(4, opts.minAreaFraction * width * height);
  const contours = traceContours(mask, width, height)
    .filter(c => Math.abs(polygonArea(c)) >= minArea)
    .map(c => simplifyClosed(c, opts.simplify))
    .filter(c => c.length >= 3);

  let bounds: TraceResult['bounds'] = null;
  for (const contour of contours) {
    for (const p of contour) {
      if (!bounds) bounds = { minX: p.x, minY: p.y, maxX: p.x, maxY: p.y };
      else {
        if (p.x < bounds.minX) bounds.minX = p.x;
        if (p.y < bounds.minY) bounds.minY = p.y;
        if (p.x > bounds.maxX) bounds.maxX = p.x;
        if (p.y > bounds.maxY) bounds.maxY = p.y;
      }
    }
  }
  return { contours, threshold, bounds, width, height };
}

/* ---------------- Letter box and SVG output ---------------- */

export const GLYPH_BOX = 100;

export type FitMode = 'fit_ink' | 'keep_frame';

/**
 * Map source pixels into the 100 × 100 letter box.
 *   fit_ink:    the ink is scaled to fill the box (minus the margin) and centred.
 *   keep_frame: the whole source frame becomes the box, so a letter keeps its size
 *               and position relative to the frame it was cropped with.
 */
export function fitToBox(result: TraceResult, mode: FitMode, margin = 8): (p: Point) => Point {
  if (mode === 'keep_frame' || !result.bounds) {
    const scale = GLYPH_BOX / Math.max(result.width, result.height);
    const dx = (GLYPH_BOX - result.width * scale) / 2;
    const dy = (GLYPH_BOX - result.height * scale) / 2;
    return p => ({ x: p.x * scale + dx, y: p.y * scale + dy });
  }
  const { minX, minY, maxX, maxY } = result.bounds;
  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxY - minY);
  const scale = (GLYPH_BOX - margin * 2) / Math.max(w, h);
  const dx = (GLYPH_BOX - w * scale) / 2 - minX * scale;
  const dy = (GLYPH_BOX - h * scale) / 2 - minY * scale;
  return p => ({ x: p.x * scale + dx, y: p.y * scale + dy });
}

const fmt = (n: number) => String(Math.round(n * 10) / 10);

function turnAngle(prev: Point, cur: Point, next: Point): number {
  const a = Math.atan2(cur.y - prev.y, cur.x - prev.x);
  const b = Math.atan2(next.y - cur.y, next.x - cur.x);
  let d = Math.abs(b - a);
  if (d > Math.PI) d = 2 * Math.PI - d;
  return d;
}

/** Smooth path through the points. Sharp turns stay as corners; gentle ones become curves. */
export function pointsToPath(points: Point[], closed: boolean, cornerAngle = Math.PI / 3): string {
  const n = points.length;
  if (n === 0) return '';
  if (n === 1) return `M${fmt(points[0].x)} ${fmt(points[0].y)}`;
  if (n === 2) return `M${fmt(points[0].x)} ${fmt(points[0].y)}L${fmt(points[1].x)} ${fmt(points[1].y)}`;
  const at = (i: number): Point => (closed ? points[((i % n) + n) % n] : points[Math.max(0, Math.min(n - 1, i))]);
  const isCorner = (i: number): boolean => {
    if (!closed && (i <= 0 || i >= n - 1)) return true;
    return turnAngle(at(i - 1), at(i), at(i + 1)) > cornerAngle;
  };
  let d = `M${fmt(points[0].x)} ${fmt(points[0].y)}`;
  const segments = closed ? n : n - 1;
  for (let i = 0; i < segments; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    const c1 = isCorner(i) ? p1 : { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = isCorner(i + 1) ? p2 : { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    if (c1 === p1 && c2 === p2) {
      d += `L${fmt(p2.x)} ${fmt(p2.y)}`;
    } else {
      d += `C${fmt(c1.x)} ${fmt(c1.y)} ${fmt(c2.x)} ${fmt(c2.y)} ${fmt(p2.x)} ${fmt(p2.y)}`;
    }
  }
  return closed ? `${d}Z` : d;
}

export function outlineToPath(result: TraceResult, mode: FitMode, margin = 8): string {
  const map = fitToBox(result, mode, margin);
  return result.contours.map(contour => pointsToPath(contour.map(map), true)).join('');
}

export type GlyphShape = {
  /** Filled outline, from a traced photo. */
  outlinePath?: string;
  /** Pen strokes drawn by hand, in letter-box coordinates. */
  strokes?: Point[][];
  strokeWidth?: number;
};

export function buildGlyphSvg(shape: GlyphShape): string {
  const parts: string[] = [];
  if (shape.outlinePath) {
    parts.push(`<path fill="currentColor" fill-rule="evenodd" d="${shape.outlinePath}"/>`);
  }
  const strokes = (shape.strokes ?? []).filter(s => s.length > 0);
  if (strokes.length > 0) {
    const d = strokes.map(s => {
      const simplified = simplifyStroke(s, 0.6);
      // A tap leaves a dot.
      if (simplified.length === 1) return `M${fmt(simplified[0].x)} ${fmt(simplified[0].y)}l0.01 0`;
      return pointsToPath(simplified, false, Math.PI / 2.5);
    }).join('');
    parts.push(`<path fill="none" stroke="currentColor" stroke-width="${fmt(shape.strokeWidth ?? 8)}" stroke-linecap="round" stroke-linejoin="round" d="${d}"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${GLYPH_BOX} ${GLYPH_BOX}">${parts.join('')}</svg>`;
}

export function svgToDataUri(svg: string): string {
  const bytes = new TextEncoder().encode(svg);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return `data:image/svg+xml;base64,${btoa(binary)}`;
}

/** First unused character in the Unicode Private Use Area, for a letter with no Unicode equivalent. */
export function nextPrivateUseChar(usedScriptSeqs: string[]): string {
  const used = new Set<number>();
  for (const seq of usedScriptSeqs) {
    for (const ch of seq) used.add(ch.codePointAt(0)!);
  }
  for (let cp = 0xe000; cp <= 0xf8ff; cp++) {
    if (!used.has(cp)) return String.fromCodePoint(cp);
  }
  return String.fromCodePoint(0xe000);
}
