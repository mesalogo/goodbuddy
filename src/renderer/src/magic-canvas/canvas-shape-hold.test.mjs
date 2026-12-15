/* global HTMLCanvasElement, document, Event, performance */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Path } from 'fabric';
import { mountCanvasNote } from './canvas-note.mjs';

vi.mock('fabric', () => {
  class Shape {
    constructor(first, second) {
      Object.assign(this, Array.isArray(first) || typeof first === 'string' ? second : first);
    }
    set(values) { Object.assign(this, values); }
    setCoords() {}
  }
  return {
    FabricObject: {},
    Canvas: class {
      constructor(element) {
        this.upperCanvasEl = element;
        this.objects = [];
        this.handlers = {};
        globalThis.__shapeHoldCanvas = this;
      }
      on(name, handler) { this.handlers[name] = handler; }
      fire(name, event) { this.handlers[name]?.(event); }
      getObjects() { return this.objects; }
      getActiveObjects() { return []; }
      getActiveObject() { return null; }
      add(...objects) { this.objects.push(...objects); }
      remove(...objects) { this.objects = this.objects.filter(object => !objects.includes(object)); }
      toObject() {
        return { objects: this.objects.map(object => ({ type: object.constructor.type, canvasKind: object.canvasKind })) };
      }
      getScenePoint(event) { return { x: event.clientX, y: event.clientY }; }
      discardActiveObject() {}
      requestRenderAll() {}
      setDimensions() {}
      async loadFromJSON(json) {
        this.objects = json.objects.map(object => Object.assign(new Shape(), object, { constructor: { type: object.type } }));
      }
      async dispose() {}
    },
    FabricImage: class {}, IText: class {}, PencilBrush: class {}, StaticCanvas: class {},
    Path: class extends Shape { static type = 'Path'; },
    Rect: class extends Shape { static type = 'Rect'; },
    Ellipse: class extends Shape { static type = 'Ellipse'; },
    Polygon: class extends Shape { static type = 'Polygon'; }
  };
});
vi.mock('./canvas-flow.mjs', () => ({
  normalizeFlowContent: () => null,
  mountFlowText: () => ({
    setActive() {}, setLayout() {}, setBusy() {}, focus() {}, destroy() {},
    canUndo: () => false, canRedo: () => false, content: () => null,
    flush: async () => {}
  })
}));

let editor;
let host;
let fabric;
let now;
let changes;
beforeEach(async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    save() {}, restore() {}, setTransform() {}, clearRect() {}, fillRect() {}, drawImage() {}
  });
  now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  changes = [];
  host = document.createElement('div');
  document.body.append(host);
  editor = mountCanvasNote(host, undefined, { onChange: content => changes.push(content) });
  await editor.flush();
  fabric = globalThis.__shapeHoldCanvas;
  host.querySelector('[data-tool="pen"]').click();
});
afterEach(async () => {
  await editor.destroy();
  host.remove();
  vi.restoreAllMocks();
});

function pointer(type, x, y, target) {
  const event = new Event(type, { bubbles: true });
  Object.assign(event, { pointerId: 1, button: 0, clientX: x, clientY: y });
  target.dispatchEvent(event);
}

// Draws `points`, then holds for `holdMs` before Fabric reports the finished path.
function drawStroke(points, holdMs) {
  const upper = host.querySelector('.canvas-note-interaction-canvas');
  pointer('pointerdown', points[0].x, points[0].y, upper);
  for (const point of points.slice(1)) {
    now += 8;
    pointer('pointermove', point.x, point.y, upper);
  }
  now += holdMs;
  const path = new Path();
  fabric.add(path);
  fabric.fire('path:created', { path });
  return path;
}

const square = [];
for (const [ax, ay, bx, by] of [[10, 10, 110, 10], [110, 10, 110, 110], [110, 110, 10, 110], [10, 110, 10, 10]]) {
  for (let step = 0; step < 10; step += 1) square.push({ x: ax + ((bx - ax) * step) / 10, y: ay + ((by - ay) * step) / 10 });
}
square.push({ x: 10, y: 10 });

function kinds() {
  return changes.at(-1).pages[0].objects.map(object => object.canvasKind);
}

it('turns a held pen stroke into the recognised shape, and undo restores the ink', async () => {
  const path = drawStroke(square, 600);
  expect(fabric.getObjects()).not.toContain(path);
  expect(kinds()).toEqual(['rectangle']);
  expect(changes.at(-2).pages[0].objects.map(object => object.canvasKind)).toEqual(['pen']);
  host.querySelector('.canvas-note-undo').click();
  await editor.flush();
  await vi.waitFor(() => expect(kinds()).toEqual(['pen']));
});

it('keeps the ink when the pen lifts without holding or the stroke is not a shape', () => {
  drawStroke(square, 100);
  expect(kinds()).toEqual(['pen']);
  const scrawl = [{ x: 0, y: 0 }, { x: 30, y: 60 }, { x: 60, y: 0 }, { x: 90, y: 60 }, { x: 120, y: 0 }];
  drawStroke(scrawl, 600);
  expect(kinds()).toEqual(['pen', 'pen']);
});

it('only recognises the pen, not the highlighter', () => {
  host.querySelector('[data-tool="highlight"]').click();
  drawStroke(square, 600);
  expect(kinds()).toEqual(['highlight']);
});
