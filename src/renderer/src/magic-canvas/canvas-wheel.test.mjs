/* global HTMLCanvasElement, HTMLElement, document, WheelEvent */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mountCanvasNote } from './canvas-note.mjs';

vi.mock('fabric', () => ({
  FabricObject: {},
  Canvas: class {
    constructor(element) { this.upperCanvasEl = element; }
    on() {}
    getObjects() { return []; }
    getActiveObjects() { return []; }
    toObject() { return { objects: [] }; }
    discardActiveObject() {}
    requestRenderAll() {}
    setDimensions() {}
    async loadFromJSON() {}
    async dispose() {}
  },
  FabricImage: class {}, IText: class {}, Path: class {}, PencilBrush: class {}, StaticCanvas: class {},
  Rect: class {}, Ellipse: class {}, Polygon: class {}
}));
vi.mock('./canvas-flow.mjs', () => ({
  normalizeFlowContent: () => null,
  mountFlowText: (host) => {
    host.innerHTML = '<div contenteditable="true"><p>Body text</p></div>';
    return {
      setActive() {}, setLayout() {}, focus() {}, destroy() {},
      canUndo: () => false, canRedo: () => false, content: () => null,
      flush: async () => {}
    };
  }
}));

let editor;
let host;
let viewport;
let target;
beforeEach(async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    save() {}, restore() {}, setTransform() {}, clearRect() {}, fillRect() {}, drawImage() {}
  });
  host = document.createElement('div');
  document.body.append(host);
  editor = mountCanvasNote(host);
  await editor.flush();
  viewport = host.querySelector('.canvas-note-viewport');
  target = host.querySelector('.canvas-note-interaction-canvas');
  Object.defineProperties(viewport, {
    clientWidth: { value: 500, configurable: true },
    clientHeight: { value: 400, configurable: true },
    scrollWidth: { value: 1200, configurable: true },
    scrollHeight: { value: 1400, configurable: true }
  });
});
afterEach(async () => {
  await editor.destroy();
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function wheel(init = {}) {
  const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

it.each(['drawing', 'flow', 'readonly'])('scrolls both axes over %s without changing content', (mode) => {
  if (mode === 'readonly') editor.setDisabled(true);
  else host.querySelector(`[data-tool="${mode === 'flow' ? 'flow-text' : 'pen'}"]`).click();
  if (mode === 'flow') target = host.querySelector('.canvas-flow-layer p');
  const content = editor.content();
  expect(wheel({ deltaX: 120 }).defaultPrevented).toBe(true);
  expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([120, 0]);
  wheel({ deltaX: -30, deltaY: 40 });
  expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([90, 40]);
  wheel({ deltaY: 50, shiftKey: true });
  expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([140, 40]);
  wheel({ deltaX: -60, shiftKey: true });
  expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([80, 40]);
  wheel({ deltaY: -20 });
  expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([80, 20]);
  expect(editor.content()).toEqual(content);
});

it('converts line and page wheel units on the destination axis', () => {
  wheel({ deltaX: 2, deltaY: 3, deltaMode: 1 });
  expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([32, 48]);
  wheel({ deltaY: 1, deltaMode: 2, shiftKey: true });
  expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([532, 48]);
  wheel({ deltaY: 1, deltaMode: 2 });
  expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([532, 448]);
});

it('clamps at edges and only consumes events that can move the viewport', () => {
  expect(wheel({ deltaX: -100, deltaY: -100 }).defaultPrevented).toBe(false);
  expect(wheel({ deltaX: 2000, deltaY: 2000 }).defaultPrevented).toBe(true);
  expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([700, 1000]);
  expect(wheel({ deltaX: 100 }).defaultPrevented).toBe(false);
  expect(wheel({ deltaY: 100 }).defaultPrevented).toBe(false);
  expect(wheel({ deltaY: 100, shiftKey: true }).defaultPrevented).toBe(false);
  expect(wheel({ deltaX: 100, deltaY: -20 }).defaultPrevented).toBe(true);
  expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([700, 980]);
  expect(wheel().defaultPrevented).toBe(false);
});

it('leaves unscrollable axes and previously handled events alone', () => {
  Object.defineProperty(viewport, 'scrollWidth', { value: 500 });
  expect(wheel({ deltaX: 100 }).defaultPrevented).toBe(false);
  expect(wheel({ deltaY: 100, shiftKey: true }).defaultPrevented).toBe(false);
  target.addEventListener('wheel', event => event.preventDefault(), { once: true });
  wheel({ deltaY: 100 });
  expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([0, 0]);
  Object.defineProperty(viewport, 'scrollHeight', { value: 400 });
  expect(wheel({ deltaY: 100 }).defaultPrevented).toBe(false);
});

it.each(['ctrlKey', 'metaKey'])('zooms with %s without scrolling or changing content, including readonly', (modifier) => {
  editor.setDisabled(true);
  const before = editor.content();
  expect(wheel({ deltaY: -100, [modifier]: true }).defaultPrevented).toBe(true);
  expect(parseFloat(host.querySelector('.canvas-note-zoom-reset').textContent)).toBeGreaterThan(100);
  expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([0, 0]);
  expect(editor.content()).toEqual(before);
});

it('clamps toolbar zoom, resets to 100%, and keeps logical sizes and readonly controls', () => {
  const before = editor.content();
  editor.setDisabled(true);
  const click = suffix => host.querySelector(`.canvas-note-zoom-${suffix}`).click();
  for (let i = 0; i < 20; i++) click('in');
  expect(host.querySelector('.canvas-note-zoom-reset').textContent).toBe('300%');
  expect(host.querySelector('.canvas-note-zoom-in').disabled).toBe(true);
  expect(host.querySelector('.canvas-note-page').style.height).toBe('3369px');
  for (let i = 0; i < 20; i++) click('out');
  expect(host.querySelector('.canvas-note-zoom-reset').textContent).toBe('25%');
  expect(host.querySelector('.canvas-note-zoom-out').disabled).toBe(true);
  click('reset');
  expect(host.querySelector('.canvas-note-zoom-reset').textContent).toBe('100%');
  expect(host.querySelector('.canvas-note-page-surface').style.width).toBe('794px');
  click('fit');
  expect(host.querySelector('.canvas-note-zoom-fit').getAttribute('aria-pressed')).toBe('true');
  expect(parseFloat(host.querySelector('.canvas-note-page').style.width)).toBeCloseTo(500);
  click('in');
  expect(host.querySelector('.canvas-note-zoom-fit').getAttribute('aria-pressed')).toBe('false');
  expect(editor.content()).toEqual(before);
});

it.each([false, true])('opens fitted to the available width (readonly=%s)', async (readOnly) => {
  await editor.destroy();
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(500);
  editor = mountCanvasNote(host, undefined, { disabled: readOnly });
  await editor.flush();
  expect(host.querySelector('.canvas-note-zoom-fit').getAttribute('aria-pressed')).toBe('true');
  expect(parseFloat(host.querySelector('.canvas-note-page').style.width)).toBeCloseTo(500);
});

it('fits when a hidden container becomes visible and preserves subsequent manual zoom', async () => {
  await editor.destroy();
  let notifyResize;
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback) { notifyResize = callback; }
    observe() {}
    disconnect() {}
  });
  editor = mountCanvasNote(host);
  await editor.flush();
  const before = editor.content();
  viewport = host.querySelector('.canvas-note-viewport');
  Object.defineProperty(viewport, 'clientWidth', { value: 500, configurable: true });
  notifyResize([{ contentRect: { width: 500 } }]);
  await vi.waitFor(() => {
    expect(parseFloat(host.querySelector('.canvas-note-page').style.width)).toBeCloseTo(500);
  });
  host.querySelector('.canvas-note-zoom-reset').click();
  Object.defineProperty(viewport, 'clientWidth', { value: 600, configurable: true });
  const frame = new Promise(resolve => {
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(callback => {
      callback();
      resolve();
      return 0;
    });
  });
  notifyResize([{ contentRect: { width: 600 } }]);
  await frame;
  expect(host.querySelector('.canvas-note-zoom-reset').textContent).toBe('100%');
  expect(parseFloat(host.querySelector('.canvas-note-page').style.width)).toBe(794);
  expect(editor.content()).toEqual(before);
});

it('lists every shape as its own tool, grouped in a logical order', () => {
  const group = host.querySelector('.canvas-note-tool-group');
  const sequence = Array.from(group.children, element => element.dataset.tool
    ?? (element.classList.contains('canvas-note-tool-divider') ? '|' : 'attachment'));
  expect(sequence).toEqual([
    'select', '|', 'pen', 'highlight', 'eraser', '|',
    'line', 'arrow', 'rectangle', 'ellipse', '|',
    'text', 'flow-text', '|', 'image', 'attachment'
  ]);
});

it('offers fill only while a closed-shape tool is active', () => {
  const fill = host.querySelector('.canvas-note-shape-fill');
  expect(fill.hidden).toBe(true);
  host.querySelector('[data-tool="rectangle"]').click();
  expect(fill.hidden).toBe(false);
  fill.click();
  expect(fill.getAttribute('aria-pressed')).toBe('true');
  host.querySelector('[data-tool="ellipse"]').click();
  expect(fill.hidden).toBe(false);
  expect(fill.getAttribute('aria-pressed')).toBe('true');
  host.querySelector('[data-tool="arrow"]').click();
  expect(fill.hidden).toBe(true);
  expect(host.querySelector('.canvas-note-width').hidden).toBe(false);
  host.querySelector('[data-tool="select"]').click();
  expect(fill.hidden).toBe(true);
});

it('removes the wheel listener on destroy', async () => {
  await editor.destroy();
  expect(wheel({ deltaX: 100, deltaY: 100 }).defaultPrevented).toBe(false);
  expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([0, 0]);
});
