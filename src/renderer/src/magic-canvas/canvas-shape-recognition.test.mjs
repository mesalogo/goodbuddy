import { describe, expect, it } from 'vitest';
import { Polygon } from 'fabric';
import { recognizeShape } from './canvas-shape-recognition.mjs';
import { createRecognizedShape } from './canvas-shapes.mjs';
import { normalizeObjects } from './canvas-note.mjs';

// Deterministic hand wobble so the tests do not depend on Math.random.
function wobble(points, amount = 1.5) {
  return points.map((point, index) => ({
    x: point.x + Math.sin(index * 1.7) * amount,
    y: point.y + Math.cos(index * 2.3) * amount
  }));
}

function polyline(corners, steps = 20, closed = true) {
  const points = [];
  const list = closed ? [...corners, corners[0]] : corners;
  for (let index = 0; index < list.length - 1; index += 1) {
    const a = list[index];
    const b = list[index + 1];
    for (let step = 0; step < steps; step += 1) {
      points.push({ x: a.x + ((b.x - a.x) * step) / steps, y: a.y + ((b.y - a.y) * step) / steps });
    }
  }
  points.push(list[list.length - 1]);
  return points;
}

function ellipsePoints(cx, cy, rx, ry, startAngle = 0.4, count = 60) {
  return Array.from({ length: count + 1 }, (_, index) => {
    const angle = startAngle + (index / count) * Math.PI * 2;
    return { x: cx + Math.cos(angle) * rx, y: cy + Math.sin(angle) * ry };
  });
}

// Start mid-edge, as people usually do, by rotating the corner order and splitting the first edge.
function startingMidEdge(corners) {
  const [a, b] = corners;
  const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  return [middle, ...corners.slice(1), a, middle];
}

describe('recognizeShape', () => {
  it('straightens a wobbly line and snaps it to the axis', () => {
    const shape = recognizeShape(wobble(polyline([{ x: 10, y: 50 }, { x: 210, y: 58 }], 40, false), 1));
    expect(shape.kind).toBe('line');
    expect(shape.start.x).toBeCloseTo(10 + Math.sin(0) * 1, 0);
    expect(shape.end.y).toBeCloseTo(shape.start.y, 5);
  });

  it('keeps a diagonal line diagonal', () => {
    const shape = recognizeShape(polyline([{ x: 0, y: 0 }, { x: 100, y: 80 }], 30, false));
    expect(shape).toEqual({ kind: 'line', start: { x: 0, y: 0 }, end: { x: 100, y: 80 } });
  });

  it('recognises an upright rectangle drawn from the middle of an edge', () => {
    const corners = [{ x: 20, y: 30 }, { x: 220, y: 30 }, { x: 220, y: 130 }, { x: 20, y: 130 }];
    const shape = recognizeShape(wobble(polyline(startingMidEdge(corners), 15, false)));
    expect(shape.kind).toBe('rectangle');
    expect(shape.left).toBeCloseTo(20, -1);
    expect(shape.top).toBeCloseTo(30, -1);
    expect(shape.width).toBeCloseTo(200, -1);
    expect(shape.height).toBeCloseTo(100, -1);
  });

  it('recognises a triangle and a tilted quadrilateral as polygons', () => {
    const triangle = recognizeShape(wobble(polyline([{ x: 100, y: 10 }, { x: 190, y: 160 }, { x: 10, y: 160 }])));
    expect(triangle.kind).toBe('polygon');
    expect(triangle.points).toHaveLength(3);
    const diamond = recognizeShape(wobble(polyline([{ x: 100, y: 0 }, { x: 200, y: 100 }, { x: 100, y: 200 }, { x: 0, y: 100 }])));
    expect(diamond.kind).toBe('polygon');
    expect(diamond.points).toHaveLength(4);
  });

  it('recognises circles and ellipses, including an overshooting close', () => {
    const circle = recognizeShape(wobble(ellipsePoints(100, 100, 60, 60)));
    expect(circle.kind).toBe('ellipse');
    expect(circle.width).toBeCloseTo(120, -1);
    const overshoot = [...ellipsePoints(200, 100, 120, 50), ...ellipsePoints(200, 100, 120, 50, 0.4, 60).slice(1, 6)];
    const ellipse = recognizeShape(wobble(overshoot));
    expect(ellipse.kind).toBe('ellipse');
    expect(ellipse.width / ellipse.height).toBeGreaterThan(2);
  });

  it('leaves handwriting, open curves, scribbles and tiny marks alone', () => {
    const arc = ellipsePoints(100, 100, 60, 60, 0, 60).slice(0, 35);
    expect(recognizeShape(arc)).toBeNull();
    const zigzag = polyline([{ x: 0, y: 0 }, { x: 20, y: 60 }, { x: 40, y: 0 }, { x: 60, y: 60 }, { x: 80, y: 0 }], 10, false);
    expect(recognizeShape(zigzag)).toBeNull();
    const scribble = Array.from({ length: 80 }, (_, index) => ({
      x: 100 + Math.sin(index * 0.9) * 50 * Math.cos(index * 0.13),
      y: 100 + Math.cos(index * 1.3) * 50
    }));
    scribble.push(scribble[0]);
    expect(recognizeShape(scribble)).toBeNull();
    expect(recognizeShape(polyline([{ x: 0, y: 0 }, { x: 6, y: 4 }], 5, false))).toBeNull();
    expect(recognizeShape([])).toBeNull();
    expect(recognizeShape(null)).toBeNull();
  });
});

describe('createRecognizedShape', () => {
  const rgba = (hex, alpha) => `rgba(${hex},${alpha})`;
  const style = { color: '#111827', width: 2, filled: false };

  it('builds a polygon that survives saving and reloading', async () => {
    const points = [{ x: 100, y: 10 }, { x: 190, y: 160 }, { x: 10, y: 160 }];
    const object = createRecognizedShape({ kind: 'polygon', points }, style, rgba);
    expect(object.canvasKind).toBe('polygon');
    const [saved] = normalizeObjects([object.toObject(['canvasKind'])]);
    expect(saved).toMatchObject({ type: 'Polygon', canvasKind: 'polygon', points });
    const restored = await Polygon.fromObject(saved);
    expect(restored.points).toEqual(points);
    expect([restored.left, restored.top]).toEqual([object.left, object.top]);
  });

  it('maps every recogniser result onto a shape kind', () => {
    expect(createRecognizedShape({ kind: 'line', start: { x: 0, y: 0 }, end: { x: 9, y: 9 } }, style, rgba).canvasKind).toBe('line');
    const rect = createRecognizedShape({ kind: 'rectangle', left: 5, top: 6, width: 30, height: 20 }, style, rgba);
    expect([rect.canvasKind, rect.left, rect.top, rect.width, rect.height]).toEqual(['rectangle', 5, 6, 30, 20]);
    const ellipse = createRecognizedShape({ kind: 'ellipse', left: 0, top: 0, width: 30, height: 20 }, style, rgba);
    expect([ellipse.canvasKind, ellipse.rx, ellipse.ry]).toEqual(['ellipse', 15, 10]);
    expect(createRecognizedShape(null, style, rgba)).toBeNull();
    expect(createRecognizedShape({ kind: 'polygon', points: [] }, style, rgba)).toBeNull();
  });
});
