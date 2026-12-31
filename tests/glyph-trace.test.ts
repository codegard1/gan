import { describe, expect, it } from 'vitest';
import {
  buildGlyphSvg,
  fitToBox,
  nextPrivateUseChar,
  otsuThreshold,
  outlineToPath,
  polygonArea,
  simplifyClosed,
  svgToDataUri,
  toGray,
  traceContours,
  traceImage
} from '../src/core/glyph-trace.js';

/** Grey paper with a darker "ink" shape painted by a predicate. */
function paint(width: number, height: number, ink: (x: number, y: number) => boolean, paper = 230, pen = 30): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = ink(x, y) ? pen : paper;
      const p = (y * width + x) * 4;
      rgba[p] = v; rgba[p + 1] = v; rgba[p + 2] = v; rgba[p + 3] = 255;
    }
  }
  return rgba;
}

describe('glyph tracing', () => {
  it('finds the split between paper and ink', () => {
    const gray = toGray(paint(20, 20, (x, y) => x > 5 && x < 15 && y > 5 && y < 15), 20, 20);
    const t = otsuThreshold(gray);
    expect(t).toBeGreaterThanOrEqual(30);
    expect(t).toBeLessThan(230);
  });

  it('outlines a filled square exactly', () => {
    const mask = new Uint8Array(100);
    for (let y = 2; y < 6; y++) for (let x = 3; x < 8; x++) mask[y * 10 + x] = 1;
    const contours = traceContours(mask, 10, 10);
    expect(contours).toHaveLength(1);
    expect(Math.abs(polygonArea(contours[0]))).toBe(20);
    expect(simplifyClosed(contours[0], 0.5)).toHaveLength(4);
  });

  it('traces a ring as an outline plus a hole wound the other way', () => {
    const ring = (x: number, y: number) => {
      const d = Math.hypot(x - 50, y - 50);
      return d < 35 && d > 20;
    };
    const res = traceImage(paint(100, 100, ring), 100, 100, { flatten: false, blur: 0 });
    expect(res.contours).toHaveLength(2);
    const areas = res.contours.map(polygonArea);
    expect(Math.sign(areas[0])).toBe(-Math.sign(areas[1]));
    const inkArea = Math.abs(areas[0] + areas[1]);
    expect(inkArea).toBeGreaterThan(Math.PI * (35 ** 2 - 20 ** 2) * 0.9);
    expect(inkArea).toBeLessThan(Math.PI * (35 ** 2 - 20 ** 2) * 1.1);
  });

  it('ignores specks and survives a lighting gradient', () => {
    const bar = (x: number, y: number) => (x > 30 && x < 40 && y > 15 && y < 85) || (x === 80 && y === 80);
    const rgba = paint(100, 100, bar);
    // Darken the right-hand side like a shadow across the page.
    for (let y = 0; y < 100; y++) {
      for (let x = 0; x < 100; x++) {
        const p = (y * 100 + x) * 4;
        const shade = 1 - (x / 100) * 0.45;
        rgba[p] *= shade; rgba[p + 1] *= shade; rgba[p + 2] *= shade;
      }
    }
    const res = traceImage(rgba, 100, 100);
    expect(res.contours).toHaveLength(1);
    expect(res.bounds!.minX).toBeGreaterThan(25);
    expect(res.bounds!.maxX).toBeLessThan(45);
  });

  it('scales the ink into the letter box and writes a compact SVG', () => {
    const res = traceImage(paint(200, 100, (x, y) => x > 120 && x < 160 && y > 20 && y < 80), 200, 100, { flatten: false, blur: 0 });
    const map = fitToBox(res, 'fit_ink', 10);
    const topLeft = map({ x: res.bounds!.minX, y: res.bounds!.minY });
    const bottomRight = map({ x: res.bounds!.maxX, y: res.bounds!.maxY });
    expect(topLeft.y).toBeCloseTo(10, 0);
    expect(bottomRight.y).toBeCloseTo(90, 0);
    expect((topLeft.x + bottomRight.x) / 2).toBeCloseTo(50, 0);

    const kept = fitToBox(res, 'keep_frame');
    expect(kept({ x: 200, y: 100 })).toEqual({ x: 100, y: 75 });

    const svg = buildGlyphSvg({ outlinePath: outlineToPath(res, 'fit_ink') });
    expect(svg).toContain('viewBox="0 0 100 100"');
    expect(svg).toContain('fill="currentColor"');
    expect(svgToDataUri(svg)).toMatch(/^data:image\/svg\+xml;base64,/);
    expect(svgToDataUri(svg).length).toBeLessThan(2000);
  });

  it('builds pen strokes, including a dot', () => {
    const svg = buildGlyphSvg({
      strokes: [[{ x: 10, y: 10 }, { x: 30, y: 12 }, { x: 50, y: 40 }, { x: 80, y: 90 }], [{ x: 50, y: 50 }]],
      strokeWidth: 9
    });
    expect(svg).toContain('stroke-width="9"');
    expect(svg).toContain('M50 50l0.01 0');
  });

  it('hands out unused private-use characters', () => {
    expect(nextPrivateUseChar([])).toBe('\ue000');
    expect(nextPrivateUseChar(['\ue000', 'α', '\ue001'])).toBe('\ue002');
  });
});
