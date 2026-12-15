import { describe, expect, it } from 'vitest';
import {
  constrainShapeEnd,
  createShapeObject,
  isShapeFilled,
  isShapeLargeEnough,
  NO_FILL,
  SHAPE_KINDS,
  shapePathData
} from './canvas-shapes.mjs';
import { normalizeObjects } from './canvas-note.mjs';

const rgba = (hex, alpha) => `rgba(${hex},${alpha})`;
const style = { color: '#2563eb', width: 3, filled: false };

describe('shape geometry', () => {
  it('snaps lines to 45° steps and squares closed shapes when constrained', () => {
    const start = { x: 0, y: 0 };
    expect(constrainShapeEnd('line', start, { x: 100, y: 10 }, true)).toEqual({ x: 100.5, y: 0 });
    const diagonal = constrainShapeEnd('arrow', start, { x: 100, y: 90 }, true);
    expect(diagonal.x).toBeCloseTo(diagonal.y);
    expect(constrainShapeEnd('rectangle', start, { x: -40, y: 25 }, true)).toEqual({ x: -40, y: 40 });
    expect(constrainShapeEnd('ellipse', start, { x: 30, y: 50 }, false)).toEqual({ x: 30, y: 50 });
  });

  it('ignores stray clicks', () => {
    expect(isShapeLargeEnough({ x: 5, y: 5 }, { x: 6, y: 7 })).toBe(false);
    expect(isShapeLargeEnough({ x: 5, y: 5 }, { x: 5, y: 20 })).toBe(true);
  });

  it('draws an open arrow head at the end point, no longer than half the shaft', () => {
    expect(shapePathData('line', { x: 0, y: 0 }, { x: 10, y: 0 }, 3)).toBe('M 0 0 L 10 0');
    const arrow = shapePathData('arrow', { x: 0, y: 0 }, { x: 100, y: 0 }, 3);
    const numbers = arrow.match(/-?\d+(?:\.\d+)?/g).map(Number);
    expect(arrow.startsWith('M 0 0 L 100 0 M ')).toBe(true);
    // Both barbs sit 12px (4 × width) back from the tip and meet at it.
    expect(numbers[4]).toBeCloseTo(100 - 12 * Math.cos(Math.PI / 7));
    expect(numbers.slice(6, 8)).toEqual([100, 0]);
    const short = shapePathData('arrow', { x: 0, y: 0 }, { x: 8, y: 0 }, 20);
    expect(Number(short.split(' ')[7])).toBeGreaterThanOrEqual(4 - 0.01);
  });
});

describe('shape objects', () => {
  it.each(SHAPE_KINDS)('creates a %s that survives canvas normalization', (kind) => {
    const object = createShapeObject(kind, { x: 120, y: 80 }, { x: 40, y: 20 }, style, rgba);
    expect(object.canvasKind).toBe(kind);
    expect(object.stroke).toBe('#2563eb');
    expect(object.strokeUniform).toBe(true);
    const saved = object.toObject(['canvasKind']);
    const [normalized] = normalizeObjects([saved]);
    expect(normalized).toMatchObject({ canvasKind: kind, type: saved.type, stroke: '#2563eb' });
    if (kind === 'line' || kind === 'arrow') expect(normalized.path).toEqual(saved.path);
  });

  it('positions closed shapes by their dragged box, whichever corner started it', () => {
    const rect = createShapeObject('rectangle', { x: 120, y: 80 }, { x: 40, y: 20 }, style, rgba);
    expect([rect.left, rect.top, rect.width, rect.height]).toEqual([40, 20, 80, 60]);
    const ellipse = createShapeObject('ellipse', { x: 0, y: 0 }, { x: 50, y: 30 }, style, rgba);
    expect([ellipse.rx, ellipse.ry]).toEqual([25, 15]);
  });

  it('fills closed shapes with a translucent tint of the stroke only when asked', () => {
    const empty = createShapeObject('rectangle', { x: 0, y: 0 }, { x: 10, y: 10 }, style, rgba);
    expect(empty.fill).toBe(NO_FILL);
    expect(isShapeFilled(empty)).toBe(false);
    const filled = createShapeObject('ellipse', { x: 0, y: 0 }, { x: 10, y: 10 }, { ...style, filled: true }, rgba);
    expect(filled.fill).toBe('rgba(#2563eb,0.2)');
    expect(isShapeFilled(filled)).toBe(true);
    // Lines never fill, even with the toggle on.
    const line = createShapeObject('line', { x: 0, y: 0 }, { x: 10, y: 10 }, { ...style, filled: true }, rgba);
    expect(line.fill).toBe(NO_FILL);
  });

  it('drops shapes whose kind and Fabric type disagree', () => {
    expect(normalizeObjects([
      { type: 'Rect', canvasKind: 'ellipse', rx: 1, ry: 1 },
      { type: 'Ellipse', canvasKind: 'line' },
      { type: 'Ellipse', canvasKind: 'ellipse', rx: 4, ry: 2, fill: { type: 'linear' } }
    ])).toEqual([]);
  });
});
