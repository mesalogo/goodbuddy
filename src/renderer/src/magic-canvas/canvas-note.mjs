// Adapted from PeopleLib (MIT). See NOTICE.md.
/* global document, FileReader, DOMException, AbortController, clearTimeout, setTimeout, HTMLInputElement, HTMLSelectElement, HTMLTextAreaElement, Element, Worker, atob, Blob, URL, performance */
import {
  Canvas,
  FabricImage,
  FabricObject,
  IText,
  StaticCanvas
} from 'fabric';
import { mountFlowText, normalizeFlowContent } from './canvas-flow.mjs';
import { mountContinuousPages } from './continuous-pages.mjs';
import { isPressureStroke, PressureBrush } from './canvas-pressure-brush.mjs';
import {
  ALL_SHAPE_KINDS,
  CLOSED_SHAPE_KINDS,
  constrainShapeEnd,
  createRecognizedShape,
  createShapeObject,
  isShapeFilled,
  isShapeLargeEnough,
  SHAPE_KINDS,
  shapeFill
} from './canvas-shapes.mjs';
import { recognizeShape } from './canvas-shape-recognition.mjs';
import { invertMatrix, multiplyMatrix, writeCanvasPdf } from './canvas-pdf-export.mjs';

const VERSION = 2;
const HISTORY_LIMIT = 50;
const DEFAULT_WIDTH = 794;
const DEFAULT_HEIGHT = 1123;
const MAX_DIMENSION = 3000;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3;
const MAX_CANVAS_PIXELS = 24 * 1024 * 1024;
// Holding the pen this long (ms) within this many screen pixels before lifting
// turns the stroke into a recognised shape.
const SHAPE_HOLD_MS = 450;
const SHAPE_HOLD_TOLERANCE = 4;
// Custom fields Fabric must serialize; attachment cards carry their file payload.
const SERIAL_PROPS = ['canvasKind', 'name', 'mimeType', 'size', 'dataUrl'];
const COMMON_OBJECT_KEYS = [
  'type', 'version', 'canvasKind', 'originX', 'originY', 'left', 'top', 'width',
  'height', 'fill', 'stroke', 'strokeWidth', 'strokeDashArray', 'strokeLineCap',
  'strokeDashOffset', 'strokeLineJoin', 'strokeUniform', 'strokeMiterLimit',
  'scaleX', 'scaleY', 'angle', 'flipX', 'flipY', 'opacity', 'visible',
  'backgroundColor', 'fillRule', 'paintFirst', 'globalCompositeOperation',
  'skewX', 'skewY'
];
const OBJECT_KEYS_BY_KIND = {
  pen: ['path'],
  highlight: ['path'],
  line: ['path'],
  arrow: ['path'],
  rectangle: ['rx', 'ry'],
  ellipse: ['rx', 'ry'],
  polygon: ['points'],
  text: [
    'fontSize', 'fontWeight', 'fontFamily', 'fontStyle', 'lineHeight', 'text',
    'charSpacing', 'textAlign', 'styles', 'pathStartOffset', 'pathSide',
    'pathAlign', 'underline', 'overline', 'linethrough', 'textBackgroundColor',
    'direction', 'textDecorationThickness', 'textDecorationColor'
  ],
  image: ['src', 'crossOrigin', 'cropX', 'cropY'],
  attachment: ['text', 'fontSize', 'fontFamily', 'fontWeight', 'fontStyle', 'lineHeight', 'charSpacing', 'textAlign', 'fill', 'backgroundColor', 'padding', 'name', 'mimeType', 'size', 'dataUrl']
};
const TEMPLATE_NAMES = new Set(['blank', 'lined', 'grid', 'dots']);
const IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp'
]);
const PAIR_BY_KIND = Object.freeze({
  pen: 'Path',
  highlight: 'Path',
  text: 'IText',
  image: 'Image',
  attachment: 'IText',
  line: 'Path',
  arrow: 'Path',
  rectangle: 'Rect',
  ellipse: 'Ellipse',
  polygon: 'Polygon'
});
const ASSET_ID_RE = /^[a-z0-9][a-z0-9_-]{0,127}$/i;
const PAGE_ID_RE = /^[a-z0-9][a-z0-9_-]{0,127}$/i;
const IMAGE_DATA_RE = /^data:image\/(?:jpeg|png|gif|webp);base64,[a-z0-9+/]+={0,2}$/i;

FabricObject.customProperties = [
  ...new Set([...(FabricObject.customProperties || []), ...SERIAL_PROPS])
];

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function makeId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const values = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(values);
  else {
    for (let index = 0; index < values.length; index += 1) {
      values[index] = Math.floor(Math.random() * 256);
    }
  }
  values[6] = (values[6] & 0x0f) | 0x40;
  values[8] = (values[8] & 0x3f) | 0x80;
  const hex = Array.from(values, (value) => value.toString(16).padStart(2, '0'));
  return [
    hex.slice(0, 4).join(''),
    hex.slice(4, 6).join(''),
    hex.slice(6, 8).join(''),
    hex.slice(8, 10).join(''),
    hex.slice(10).join('')
  ].join('-');
}

function finiteDimension(value, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0 || number > MAX_DIMENSION) return fallback;
  return Math.max(1, Math.round(number));
}

function fitDimensions(width, height) {
  let nextWidth = finiteDimension(width, DEFAULT_WIDTH);
  let nextHeight = finiteDimension(height, DEFAULT_HEIGHT);
  const pixels = nextWidth * nextHeight;
  if (pixels > MAX_CANVAS_PIXELS) {
    const scale = Math.sqrt(MAX_CANVAS_PIXELS / pixels);
    nextWidth = Math.max(1, Math.round(nextWidth * scale));
    nextHeight = Math.max(1, Math.round(nextHeight * scale));
  }
  return { width: nextWidth, height: nextHeight };
}

function isSafeImageDataUrl(value) {
  return typeof value === 'string' && IMAGE_DATA_RE.test(value);
}

function hasUnsafeObjectValue(value, rootImage = false, depth = 0) {
  if (!value || typeof value !== 'object') return false;
  if (depth > 40) return true;
  if (Array.isArray(value)) {
    return value.some((entry) => hasUnsafeObjectValue(entry, false, depth + 1));
  }
  for (const [key, entry] of Object.entries(value)) {
    if (key === 'clipPath' && entry != null) return true;
    if ((key === 'src' || key === 'source') && entry != null) {
      if (!(rootImage && key === 'src' && isSafeImageDataUrl(entry))) return true;
    }
    if ((key === 'fill' || key === 'stroke') && entry && typeof entry === 'object') {
      return true;
    }
    if (entry && typeof entry === 'object' && hasUnsafeObjectValue(entry, false, depth + 1)) {
      return true;
    }
  }
  return false;
}

// Exported for tests: the whitelist every saved or pasted canvas object passes through.
export function normalizeObjects(value) {
  if (!Array.isArray(value)) return [];
  const objects = [];
  for (const candidate of value) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) continue;
    const kind = candidate.canvasKind;
    if (PAIR_BY_KIND[kind] !== candidate.type) continue;
    if (kind === 'image' && !isSafeImageDataUrl(candidate.src)) continue;
    if (hasUnsafeObjectValue(candidate, kind === 'image')) continue;
    const clean = {};
    for (const key of [...COMMON_OBJECT_KEYS, ...OBJECT_KEYS_BY_KIND[kind]]) {
      if (Object.prototype.hasOwnProperty.call(candidate, key) && candidate[key] !== undefined) {
        clean[key] = cloneJson(candidate[key]);
      }
    }
    objects.push(clean);
  }
  return objects;
}

function normalizeBackground(value) {
  if (value?.type === 'template' && TEMPLATE_NAMES.has(value.template)) {
    return { type: 'template', template: value.template };
  }
  if (value?.type === 'pdf' && Number.isInteger(value.page) && value.page > 0) {
    const assetId = typeof value.assetId === 'string' && ASSET_ID_RE.test(value.assetId)
      ? value.assetId
      : null;
    if (assetId) {
      const background = { type: 'pdf', page: value.page };
      if (assetId) background.assetId = assetId;
      return background;
    }
  }
  return { type: 'template', template: 'blank' };
}

function normalizePage(value, usedIds) {
  const dimensions = fitDimensions(value?.width, value?.height);
  let id = typeof value?.id === 'string' && PAGE_ID_RE.test(value.id) ? value.id : makeId();
  while (usedIds.has(id)) id = makeId();
  usedIds.add(id);
  return {
    id,
    width: dimensions.width,
    height: dimensions.height,
    background: normalizeBackground(value?.background),
    objects: normalizeObjects(value?.objects),
    flowAuto: value?.flowAuto === true
  };
}

function normalizeContent(value) {
  const usedIds = new Set();
  const sourcePages = (value?.version === 1 || value?.version === VERSION)
    && Array.isArray(value.pages)
    ? value.pages
    : [];
  const pages = sourcePages.map((page) => normalizePage(page, usedIds));
  if (!pages.length) {
    pages.push(normalizePage({
      width: DEFAULT_WIDTH,
      height: DEFAULT_HEIGHT,
      background: { type: 'template', template: 'blank' },
      objects: []
    }, usedIds));
  }
  const flow = value?.version === VERSION ? normalizeFlowContent(value.flow) : null;
  return { version: VERSION, pages, ...(flow ? { flow } : {}) };
}

function pageSnapshot(page) {
  return {
    width: page.width,
    height: page.height,
    background: cloneJson(page.background),
    objects: cloneJson(page.objects),
    flowAuto: page.flowAuto === true
  };
}

function snapshotString(page) {
  return JSON.stringify(pageSnapshot(page));
}

function makeRuntimePage(value) {
  const page = {
    id: value.id,
    width: value.width,
    height: value.height,
    background: cloneJson(value.background),
    objects: cloneJson(value.objects),
    flowAuto: value.flowAuto === true,
    history: [],
    historyIndex: 0
  };
  page.history = [snapshotString(page)];
  return page;
}

function applySnapshot(page, snapshot) {
  const dimensions = fitDimensions(snapshot?.width, snapshot?.height);
  page.width = dimensions.width;
  page.height = dimensions.height;
  page.background = normalizeBackground(snapshot?.background);
  page.objects = normalizeObjects(snapshot?.objects);
  page.flowAuto = snapshot?.flowAuto === true;
}

function rgba(hex, alpha) {
  const value = String(hex || '#ff4d4f').replace('#', '');
  const full = value.length === 3 ? value.split('').map((part) => part + part).join('') : value;
  if (!/^[0-9a-f]{6}$/i.test(full)) return `rgba(255,77,79,${alpha})`;
  const number = Number.parseInt(full, 16);
  return `rgba(${number >> 16},${(number >> 8) & 255},${number & 255},${alpha})`;
}

// Text lines of a floating text object, in page pixels, for the PDF text layer.
// Each run's origin is the start of the line's baseline; y grows downward.
function objectTextRuns(object) {
  if ((object?.canvasKind !== 'text' && object?.canvasKind !== 'attachment')
    || !Array.isArray(object.textLines)) return [];
  const matrix = object.calcTransformMatrix();
  const fontSize = Number(object.fontSize) || 16;
  const runs = [];
  let top = -object.height / 2;
  object.textLines.forEach((line, index) => {
    const width = object.getLineWidth(index);
    if (String(line).trim() && width > 0) {
      const left = -object.width / 2 + object._getLineLeftOffset(index);
      runs.push({
        matrix: multiplyMatrix(matrix, [1, 0, 0, 1, left, top + fontSize]),
        fontSize,
        width,
        text: String(line)
      });
    }
    top += object.getHeightOfLine(index);
  });
  return runs;
}

// Part of `element` visible on screen: its box clipped by the window and every
// ancestor that clips overflow. Returns null when nothing is visible.
function visibleRect(element) {
  if (!element?.isConnected) return null;
  const box = element.getBoundingClientRect();
  let top = Math.max(box.top, 0);
  let left = Math.max(box.left, 0);
  let bottom = Math.min(box.bottom, globalThis.innerHeight || box.bottom);
  let right = Math.min(box.right, globalThis.innerWidth || box.right);
  for (let node = element.parentElement; node && bottom > top && right > left; node = node.parentElement) {
    const style = globalThis.getComputedStyle(node);
    if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
    const clip = node.getBoundingClientRect();
    top = Math.max(top, clip.top);
    left = Math.max(left, clip.left);
    bottom = Math.min(bottom, clip.bottom);
    right = Math.min(right, clip.right);
  }
  return bottom > top && right > left ? { top, left, bottom, right } : null;
}

function canvasPngBytes(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('页面图像生成失败'));
        return;
      }
      blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject);
    }, 'image/png');
  });
}

function copyPdfBytes(value) {
  if (value instanceof Uint8Array) return new Uint8Array(value);
  if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
  }
  throw new Error('PDF data is unavailable.');
}

function pdfReference(background) {
  if (background?.assetId && ASSET_ID_RE.test(background.assetId)) {
    return {
      key: `asset:${background.assetId}`,
      value: { assetId: background.assetId }
    };
  }
  throw new Error('The PDF background reference is invalid.');
}

function isCancellation(error) {
  return error?.name === 'AbortError'
    || error?.name === 'RenderingCancelledException'
    || error?.name === 'AbortException';
}

function drawTemplate(context, width, height, template) {
  context.save();
  context.clearRect(0, 0, width, height);
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.lineWidth = 1;

  if (template === 'lined') {
    context.strokeStyle = '#dbe4ee';
    for (let y = 40; y < height; y += 32) {
      context.beginPath();
      context.moveTo(0, y + 0.5);
      context.lineTo(width, y + 0.5);
      context.stroke();
    }
  } else if (template === 'grid') {
    context.strokeStyle = '#e1e7ee';
    for (let x = 0; x < width; x += 32) {
      context.beginPath();
      context.moveTo(x + 0.5, 0);
      context.lineTo(x + 0.5, height);
      context.stroke();
    }
    for (let y = 0; y < height; y += 32) {
      context.beginPath();
      context.moveTo(0, y + 0.5);
      context.lineTo(width, y + 0.5);
      context.stroke();
    }
  } else if (template === 'dots') {
    context.fillStyle = '#cbd5df';
    for (let y = 20; y < height; y += 24) {
      for (let x = 20; x < width; x += 24) {
        context.beginPath();
        context.arc(x, y, 1.2, 0, Math.PI * 2);
        context.fill();
      }
    }
  }
  context.restore();
}

const BUTTON_ICONS = Object.freeze({
  'zoom-out': '<path d="M5 12h14"/>',
  'zoom-in': '<path d="M5 12h14M12 5v14"/>',
  'tool-select': '<path d="m5 3 13 9-6 1.5L9 19Z"/><path d="m13 14 4 6"/>',
  'tool-pen': '<path d="m4 20 4.5-1 10-10a2 2 0 0 0-3-3l-10 10Z"/><path d="m14 7 3 3M4 20l1.5-4"/>',
  'tool-highlight': '<path d="m7 15 8-11 4 3-8 11H7Z"/><path d="m13 7 4 3M4 20h16"/>',
  'tool-eraser': '<path d="m4 15 8-10 7 6-7 8H7Z"/><path d="m9 19 7-11M12 19h8"/>',
  'tool-line': '<path d="M5 19 19 5"/>',
  'tool-arrow': '<path d="M5 19 19 5M10 5h9v9"/>',
  'tool-rectangle': '<rect x="4" y="6" width="16" height="12" rx="1"/>',
  'tool-ellipse': '<ellipse cx="12" cy="12" rx="9" ry="6.5"/>',
  'shape-fill': '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 14 14 4M4 20 20 4M10 20 20 10"/>',
  'tool-text': '<path d="M5 5h14M12 5v14M8 19h8"/>',
  'tool-image': '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.5"/><path d="m4 17 5-5 4 4 2-2 5 4"/>',
  'add-attachment': '<path d="M8 12.5 14.5 6a3.5 3.5 0 0 1 5 5l-8.25 8.25a5 5 0 0 1-7.1-7.1L12 4.3"/>',
  'tool-flow-text': '<path d="M4 5h16M8 5v14M5 19h6"/><path d="M14 11h6M14 15h6M14 19h6"/>',
  undo: '<path d="m9 7-5 5 5 5"/><path d="M5 12h8a6 6 0 0 1 6 6"/>',
  redo: '<path d="m15 7 5 5-5 5"/><path d="M19 12h-8a6 6 0 0 0-6 6"/>',
  'import-pdf': '<path d="M6 3h9l4 4v14H6Z"/><path d="M14 3v5h5M12 18v-7M9 14l3-3 3 3"/>',
  'export-pdf': '<path d="M6 3h9l4 4v14H6Z"/><path d="M14 3v5h5M12 10v7M9 14l3 3 3-3"/>',
  'previous-page': '<path d="m14 6-6 6 6 6"/>',
  'next-page': '<path d="m10 6 6 6-6 6"/>',
  'add-page': '<path d="M6 3h9l4 4v14H6Z"/><path d="M14 3v5h5M9 14h6M12 11v6"/>',
  'delete-page': '<path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/>'
});

function makeButton(label, title, suffix) {
  const button = document.createElement('button');
  button.type = 'button';
  button.classList.add('canvas-note-button', `canvas-note-${suffix}`);
  button.title = title;
  button.setAttribute('aria-label', title);
  const icon = BUTTON_ICONS[suffix];
  if (icon) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.classList.add('toolbar-icon', 'canvas-note-icon');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = icon;
    button.appendChild(svg);
  } else {
    button.textContent = label;
  }
  return button;
}

function makeOption(value, label) {
  const option = document.createElement('option');
  option.value = value;
  option.textContent = label;
  return option;
}

function safeSuggestedName(value) {
  const original = String(value || 'GoodBuddy-笔记.pdf')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, '-')
    .trim()
    .slice(0, 180);
  const base = original.replace(/\.pdf$/i, '') || 'GoodBuddy-笔记';
  return `${base}-标注.pdf`;
}

function readFileDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(reader.result), { once: true });
    reader.addEventListener('error', () => reject(new Error('The image could not be read.')), {
      once: true
    });
    reader.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')), {
      once: true
    });
    reader.readAsDataURL(file);
  });
}

// CSP forbids fetch() of data: URLs, so decode the base64 payload by hand.
function downloadAttachment(link) {
  const href = link.getAttribute('href') || '';
  const match = /^data:([^;,]*);base64,(.*)$/s.exec(href);
  if (!match) return false;
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  const url = URL.createObjectURL(new Blob([bytes], { type: match[1] || 'application/octet-stream' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = link.dataset.name || '附件';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return true;
}

export function mountCanvasNote(host, initialContent, options = {}) {
  if (!host || typeof host.appendChild !== 'function') {
    throw new TypeError('mountCanvasNote requires a DOM host element.');
  }

  const normalized = normalizeContent(initialContent);
  let pages = normalized.pages.map(makeRuntimePage);
  let currentIndex = 0;
  let loadedPageId = null;
  let tool = 'select';
  let style = { color: '#ff4d4f', width: 3, filled: false };
  // In-progress drag of a shape tool: start point and the live preview object.
  let shapeDraft = null;
  let restoring = false;
  let destroyed = false;
  let busy = false;
  let textTimer = 0;
  let deleteConfirmTimer = 0;
  let pendingDeletePageId = null;
  let operationQueue = Promise.resolve();
  let destroyPromise = null;
  let suggestedPdfName = 'GoodBuddy-笔记.pdf';
  let readOnly = Boolean(options.disabled);
  let zoom = 1;
  let fitWidth = true;
  let backgroundRevision = 0;
  let backgroundTimer = 0;

  const pdfDocuments = new Map();
  const backgroundCache = new Map();
  const renderTasks = new Set();
  const uiAbort = new AbortController();

  const root = document.createElement('section');
  root.className = 'canvas-note-root';
  root.tabIndex = -1;

  const toolbar = document.createElement('div');
  toolbar.className = 'canvas-note-toolbar';
  toolbar.setAttribute('role', 'toolbar');
  toolbar.setAttribute('aria-label', '自由画布工具栏');

  const toolGroup = document.createElement('span');
  toolGroup.className = 'canvas-note-tool-group';
  toolGroup.setAttribute('role', 'group');
  toolGroup.setAttribute('aria-label', '画布工具');
  const toolButtons = new Map();
  // Clusters, separated by dividers: select; freehand ink and its eraser; geometric
  // shapes; text; things inserted from files.
  const toolDefinitions = [
    ['select', '选择'],
    null,
    ['pen', '画笔（画完停住片刻再抬笔，可转为规整形状）'],
    ['highlight', '高亮'],
    ['eraser', '橡皮'],
    null,
    ['line', '直线（按住 Shift 吸附 45°）'],
    ['arrow', '箭头（按住 Shift 吸附 45°）'],
    ['rectangle', '矩形（按住 Shift 画正方形）'],
    ['ellipse', '椭圆（按住 Shift 画圆）'],
    null,
    ['text', '文字'],
    ['flow-text', '全局文本'],
    null,
    ['image', '图片']
  ];
  for (const definition of toolDefinitions) {
    if (!definition) {
      const divider = document.createElement('span');
      divider.className = 'canvas-note-tool-divider';
      divider.setAttribute('aria-hidden', 'true');
      toolGroup.appendChild(divider);
      continue;
    }
    const [name, label] = definition;
    const button = makeButton(label, label, `tool-${name}`);
    button.dataset.tool = name;
    toolButtons.set(name, button);
    toolGroup.appendChild(button);
  }
  const attachmentButton = makeButton('附件', '添加任意类型附件', 'add-attachment');
  toolGroup.appendChild(attachmentButton);

  const styleGroup = document.createElement('span');
  styleGroup.className = 'canvas-note-tool-group';
  styleGroup.setAttribute('role', 'group');
  styleGroup.setAttribute('aria-label', '画笔样式');
  const colorInput = document.createElement('input');
  colorInput.type = 'color';
  colorInput.value = style.color;
  colorInput.className = 'canvas-note-color';
  colorInput.title = '颜色';
  colorInput.setAttribute('aria-label', '画笔颜色');
  styleGroup.appendChild(colorInput);

  const widthSelect = document.createElement('select');
  widthSelect.className = 'canvas-note-width';
  widthSelect.title = '粗细';
  widthSelect.setAttribute('aria-label', '画笔粗细');
  for (const width of [1, 2, 3, 5, 8, 12, 20]) {
    widthSelect.appendChild(makeOption(String(width), `${width}px`));
  }
  widthSelect.value = String(style.width);
  styleGroup.appendChild(widthSelect);

  const fillButton = makeButton('填充', '填充形状', 'shape-fill');
  fillButton.setAttribute('aria-pressed', 'false');
  styleGroup.append(fillButton);

  const historyGroup = document.createElement('span');
  historyGroup.className = 'canvas-note-tool-group';
  historyGroup.setAttribute('role', 'group');
  historyGroup.setAttribute('aria-label', '历史操作');
  const undoButton = makeButton('撤销', '撤销', 'undo');
  const redoButton = makeButton('重做', '重做', 'redo');
  historyGroup.append(undoButton, redoButton);

  const documentGroup = document.createElement('span');
  documentGroup.className = 'canvas-note-tool-group';
  documentGroup.setAttribute('role', 'group');
  documentGroup.setAttribute('aria-label', '纸张与文件');
  const templateSelect = document.createElement('select');
  templateSelect.className = 'canvas-note-template';
  templateSelect.title = '纸张模板';
  templateSelect.setAttribute('aria-label', '纸张模板');
  templateSelect.append(
    makeOption('blank', '空白纸'),
    makeOption('lined', '横线纸'),
    makeOption('grid', '方格纸'),
    makeOption('dots', '点阵纸')
  );
  const pdfOption = makeOption('__pdf', 'PDF 底版');
  pdfOption.disabled = true;
  templateSelect.appendChild(pdfOption);
  documentGroup.appendChild(templateSelect);

  const importButton = makeButton('导入 PDF', '导入 PDF 作为底版', 'import-pdf');
  const exportButton = makeButton('导出 PDF', '导出画布笔记为 PDF', 'export-pdf');
  documentGroup.append(importButton, exportButton);

  const pageControls = document.createElement('span');
  pageControls.className = 'canvas-note-page-controls';
  pageControls.setAttribute('role', 'group');
  pageControls.setAttribute('aria-label', '页面操作');
  const previousButton = makeButton('上一页', '上一页', 'previous-page');
  const pageCounter = document.createElement('span');
  pageCounter.className = 'canvas-note-page-counter';
  pageCounter.setAttribute('aria-live', 'polite');
  const nextButton = makeButton('下一页', '下一页', 'next-page');
  const addPageButton = makeButton('加页', '添加页面', 'add-page');
  const deletePageButton = makeButton('删页', '删除当前页面', 'delete-page');
  pageControls.append(previousButton, pageCounter, nextButton, addPageButton, deletePageButton);
  const zoomControls = document.createElement('span');
  zoomControls.className = 'canvas-note-zoom-controls';
  zoomControls.setAttribute('role', 'group');
  zoomControls.setAttribute('aria-label', '画布缩放');
  const zoomOutButton = makeButton('-', '缩小（最低 25%；Ctrl/Command + 滚轮）', 'zoom-out');
  const zoomResetButton = makeButton('100%', '还原为 100%', 'zoom-reset');
  const zoomInButton = makeButton('+', '放大（最高 300%；Ctrl/Command + 滚轮）', 'zoom-in');
  const zoomFitButton = makeButton('适应宽度', '适应宽度（随窗口调整）', 'zoom-fit');
  zoomControls.append(zoomOutButton, zoomResetButton, zoomInButton, zoomFitButton);
  const navigation = document.createElement('span');
  navigation.className = 'canvas-note-navigation';
  const layoutSelect = document.createElement('select');
  layoutSelect.className = 'canvas-note-layout';
  layoutSelect.setAttribute('aria-label', '排版');
  layoutSelect.title = '排版';
  layoutSelect.append(makeOption('paged', '分页'), makeOption('continuous', '连续'));
  navigation.append(layoutSelect, zoomControls, pageControls);
  toolbar.append(toolGroup, styleGroup, historyGroup, documentGroup, navigation);

  const imageInput = document.createElement('input');
  imageInput.type = 'file';
  imageInput.accept = 'image/jpeg,image/png,image/gif,image/webp';
  imageInput.className = 'canvas-note-image-input';
  imageInput.style.display = 'none';
  const attachmentInput = document.createElement('input');
  attachmentInput.type = 'file';
  attachmentInput.className = 'canvas-note-attachment-input';
  attachmentInput.style.display = 'none';

  const viewport = document.createElement('div');
  viewport.className = 'canvas-note-viewport';
  viewport.tabIndex = 0;

  const flowToolbarHost = document.createElement('div');
  flowToolbarHost.className = 'canvas-flow-toolbar-host hidden';

  const pageShell = document.createElement('div');
  pageShell.className = 'canvas-note-page';
  pageShell.style.position = 'relative';
  const pageSurface = document.createElement('div');
  pageSurface.className = 'canvas-note-page-surface';

  const backgroundElement = document.createElement('canvas');
  backgroundElement.className = 'canvas-note-background';
  backgroundElement.setAttribute('aria-hidden', 'true');
  backgroundElement.style.position = 'absolute';
  backgroundElement.style.inset = '0';

  const annotationElement = document.createElement('canvas');
  annotationElement.className = 'canvas-note-fabric';

  const flowLayer = document.createElement('div');
  flowLayer.className = 'canvas-flow-layer';

  pageSurface.append(backgroundElement, annotationElement, flowLayer);
  pageShell.appendChild(pageSurface);
  viewport.appendChild(pageShell);
  root.append(toolbar, flowToolbarHost, viewport, imageInput, attachmentInput);
  host.textContent = '';
  host.appendChild(root);

  const fabricCanvas = new Canvas(annotationElement, {
    width: pages[0].width,
    height: pages[0].height,
    selection: true,
    preserveObjectStacking: true,
    enableRetinaScaling: true,
    // Pointer events carry pointerType and pressure for stylus input.
    enablePointerEvents: true
  });
  const fabricContainer = annotationElement.parentElement;
  if (fabricContainer) {
    fabricContainer.classList.add('canvas-note-fabric-container');
    fabricContainer.style.position = 'absolute';
    fabricContainer.style.inset = '0';
  }
  if (fabricCanvas.upperCanvasEl) {
    fabricCanvas.upperCanvasEl.tabIndex = 0;
    fabricCanvas.upperCanvasEl.classList.add('canvas-note-interaction-canvas');
  }

  const flowEditor = mountFlowText(flowLayer, flowToolbarHost, normalized.flow, {
    onError(message) {
      reportError(message);
    },
    onChange() {
      emitChange();
    },
    onPageCount(count) {
      enqueue(() => syncFlowPages(count));
    },
    onActivePage(pageIndex) {
      if (tool !== 'flow-text'
        || !Number.isInteger(pageIndex)
        || pageIndex < 0
        || pageIndex >= pages.length
        || pageIndex === currentIndex) return;
      enqueue(() => switchPage(pageIndex));
    },
    onHistoryChange() {
      updateControls();
    }
  });
  flowEditor.setActive(false);
  const continuousPages = mountContinuousPages(viewport, pageShell, {
    render: renderPagePreview,
    activate: index => { if (!busy) enqueueBusy(() => switchPage(index)); },
    onError: error => { if (!isCancellation(error)) reportError(error?.message || '页面预览失败'); }
  });
  function applyLayout() {
    continuousPages.update(pages, currentIndex, zoom);
    continuousPages.setEnabled(layoutSelect.value === 'continuous');
    fabricCanvas.calcOffset?.();
    reportVisiblePage();
  }
  layoutSelect.addEventListener('change', applyLayout, { signal: uiAbort.signal });

  function currentPage() {
    return pages[currentIndex];
  }

  function reportError(message) {
    if (destroyed || options.signal?.aborted) return;
    const text = String(message || '画布操作失败');
    try {
      options.onError?.(text);
    } catch {
      // Consumer callbacks must not break the editor.
    }
  }

  function clearDeleteConfirmation() {
    pendingDeletePageId = null;
    if (deleteConfirmTimer) clearTimeout(deleteConfirmTimer);
    deleteConfirmTimer = 0;
    deletePageButton.classList.remove('canvas-note-delete-confirm');
    deletePageButton.title = '删除当前页面';
    deletePageButton.setAttribute('aria-label', '删除当前页面');
  }

  function armDeleteConfirmation(page) {
    pendingDeletePageId = page.id;
    deletePageButton.classList.add('canvas-note-delete-confirm');
    deletePageButton.title = '再次点击，删除本页底版、手写和自由文本';
    deletePageButton.setAttribute('aria-label', deletePageButton.title);
    if (deleteConfirmTimer) clearTimeout(deleteConfirmTimer);
    deleteConfirmTimer = setTimeout(clearDeleteConfirmation, 5000);
  }

  function outputContent() {
    const flow = flowEditor.content();
    return {
      version: VERSION,
      pages: pages.map((page) => ({
        id: page.id,
        width: page.width,
        height: page.height,
        background: cloneJson(page.background),
        objects: cloneJson(page.objects),
        ...(page.flowAuto ? { flowAuto: true } : {})
      })),
      ...(flow ? { flow } : {})
    };
  }

  function emitChange() {
    if (destroyed || options.signal?.aborted || readOnly) return;
    continuousPages.update(pages, currentIndex, zoom, tool === 'flow-text');
    try {
      options.onChange?.(cloneJson(outputContent()));
    } catch {
      // Consumer callbacks must not break the editor.
    }
  }

  function captureCurrentObjects() {
    if (destroyed || restoring || !pages.length || currentPage().id !== loadedPageId) return;
    const value = fabricCanvas.toObject(SERIAL_PROPS);
    currentPage().objects = normalizeObjects(value?.objects);
    if (currentPage().objects.length) currentPage().flowAuto = false;
  }

  function updateControls() {
    if (!pages.length) return;
    const page = currentPage();
    const flowMode = tool === 'flow-text';
    const drawing = tool === 'pen' || tool === 'highlight' || SHAPE_KINDS.includes(tool);
    const selected = tool === 'select' ? fabricCanvas.getActiveObjects() : [];
    const selectedStroke = selected.some(object => ['pen', 'highlight', ...ALL_SHAPE_KINDS].includes(object.canvasKind));
    const selectedClosed = selected.filter(object => CLOSED_SHAPE_KINDS.includes(object.canvasKind));
    styleGroup.hidden = !drawing && tool !== 'text' && !selectedStroke
      && !selected.some(object => object.canvasKind === 'text');
    widthSelect.hidden = !drawing && !selectedStroke;
    fillButton.hidden = !CLOSED_SHAPE_KINDS.includes(tool) && !selectedClosed.length;
    // With closed shapes selected the toggle reflects them; otherwise the tool default.
    const fillActive = selectedClosed.length
      ? selectedClosed.every(isShapeFilled)
      : style.filled;
    fillButton.classList.toggle('canvas-note-active', fillActive);
    fillButton.setAttribute('aria-pressed', String(fillActive));
    fillButton.disabled = busy;
    pageCounter.textContent = `${currentIndex + 1} / ${pages.length}`;
    previousButton.disabled = busy || currentIndex <= 0;
    nextButton.disabled = busy || currentIndex >= pages.length - 1;
    addPageButton.disabled = busy;
    deletePageButton.disabled = busy || pages.length <= 1;
    undoButton.disabled = busy || (flowMode
      ? !flowEditor.canUndo()
      : page.historyIndex <= 0);
    redoButton.disabled = busy || (flowMode
      ? !flowEditor.canRedo()
      : page.historyIndex >= page.history.length - 1);
    importButton.disabled = busy;
    exportButton.disabled = busy;
    attachmentButton.disabled = busy;
    templateSelect.disabled = busy;
    colorInput.disabled = busy || flowMode;
    widthSelect.disabled = busy || flowMode;
    templateSelect.value = page.background.type === 'template'
      ? page.background.template
      : '__pdf';
    for (const [name, button] of toolButtons) {
      const active = name === tool;
      button.classList.toggle('canvas-note-active', active);
      button.setAttribute('aria-pressed', String(active));
      button.disabled = busy;
    }
    if (readOnly) {
      for (const control of toolbar.querySelectorAll('button, input, select')) {
        if (control !== previousButton && control !== nextButton && control !== exportButton
          && control !== layoutSelect && !zoomControls.contains(control)) control.disabled = true;
      }
    }
    zoomOutButton.disabled = busy || zoom <= MIN_ZOOM;
    zoomInButton.disabled = busy || zoom >= MAX_ZOOM;
    zoomResetButton.disabled = busy;
    zoomFitButton.disabled = busy;
    layoutSelect.disabled = busy;
  }

  function pushHistory(emit = true) {
    if (destroyed || restoring) return false;
    captureCurrentObjects();
    const page = currentPage();
    const value = snapshotString(page);
    if (page.history[page.historyIndex] === value) {
      updateControls();
      return false;
    }
    page.history = page.history.slice(0, page.historyIndex + 1);
    page.history.push(value);
    if (page.history.length > HISTORY_LIMIT) page.history.shift();
    page.historyIndex = page.history.length - 1;
    updateControls();
    if (emit) emitChange();
    return true;
  }

  function flushPendingText(emit = true) {
    if (!textTimer) return false;
    clearTimeout(textTimer);
    textTimer = 0;
    return pushHistory(emit);
  }

  function brushStyle() {
    if (!fabricCanvas.freeDrawingBrush) {
      fabricCanvas.freeDrawingBrush = new PressureBrush(fabricCanvas);
    }
    // Highlighters keep a constant width; only the pen follows stylus pressure.
    fabricCanvas.freeDrawingBrush.pressureEnabled = tool === 'pen';
    fabricCanvas.freeDrawingBrush.width = tool === 'highlight'
      ? Math.max(8, Number(style.width) * 4)
      : Math.max(1, Number(style.width));
    fabricCanvas.freeDrawingBrush.color = tool === 'highlight'
      ? rgba(style.color, 0.28)
      : style.color;
  }

  function applyMode() {
    if (destroyed) return;
    const flowing = !readOnly && tool === 'flow-text';
    const selecting = !readOnly && tool === 'select';
    const drawing = !readOnly && (tool === 'pen' || tool === 'highlight');
    fabricCanvas.isDrawingMode = drawing;
    fabricCanvas.selection = selecting;
    fabricCanvas.defaultCursor = flowing ? 'text' : (selecting ? 'default' : 'crosshair');
    fabricCanvas.hoverCursor = tool === 'eraser'
      ? 'not-allowed'
      : (selecting ? 'move' : 'crosshair');
    for (const object of fabricCanvas.getObjects()) {
      object.selectable = selecting;
      object.evented = selecting || (!readOnly && tool === 'eraser');
    }
    if (!selecting) fabricCanvas.discardActiveObject();
    if (drawing) brushStyle();
    flowEditor.setActive(flowing);
    if (fabricContainer) {
      fabricContainer.style.pointerEvents = flowing || busy || readOnly ? 'none' : 'auto';
    }
    flowLayer.style.pointerEvents = flowing && !busy ? 'auto' : 'none';
    fabricCanvas.requestRenderAll();
    updateControls();
  }

  function setTool(nextTool) {
    if (!toolButtons.has(nextTool) || destroyed) return;
    flushPendingText();
    cancelShape();
    if (nextTool !== tool) clearDeleteConfirmation();
    tool = nextTool;
    applyMode();
    if (tool === 'flow-text') flowEditor.focus();
  }

  async function addAttachment(file) {
    await addAttachmentFile(file);
  }

  function applyZoom() {
    if (destroyed) return;
    const page = currentPage();
    if (fitWidth && viewport.clientWidth > 0) {
      const css = globalThis.getComputedStyle(viewport);
      const available = viewport.clientWidth - (parseFloat(css.paddingLeft) || 0) - (parseFloat(css.paddingRight) || 0);
      zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, available / page.width));
    }
    // Only the outer box participates in layout; all three layers share logical coordinates.
    pageShell.style.width = `${page.width * zoom}px`;
    pageShell.style.height = `${page.height * zoom}px`;
    pageSurface.style.transform = `scale(${zoom})`;
    fabricCanvas.calcOffset?.();
    zoomResetButton.textContent = `${Math.round(zoom * 100)}%`;
    zoomResetButton.setAttribute('aria-label', `当前缩放 ${Math.round(zoom * 100)}%，还原为 100%`);
    zoomFitButton.setAttribute('aria-pressed', String(fitWidth));
    zoomFitButton.classList.toggle('canvas-note-active', fitWidth);
    updateControls();
    continuousPages.update(pages, currentIndex, zoom);
    if (backgroundTimer) clearTimeout(backgroundTimer);
    backgroundTimer = setTimeout(() => {
      backgroundTimer = 0;
      if (!destroyed) void paintVisibleBackground();
    }, 150);
  }

  function setZoom(value, fit = false) {
    if (destroyed || busy) return;
    fitWidth = fit;
    zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value));
    applyZoom();
  }

  function setPageDimensions(page) {
    pageSurface.style.width = `${page.width}px`;
    pageSurface.style.height = `${page.height}px`;
    // Flow pagination can update layout without repainting the current background.
    backgroundElement.style.width = `${page.width}px`;
    backgroundElement.style.height = `${page.height}px`;
    fabricCanvas.setDimensions({ width: page.width, height: page.height });
    if (fabricContainer) {
      fabricContainer.style.width = `${page.width}px`;
      fabricContainer.style.height = `${page.height}px`;
    }
    const writableWidth = Math.max(
      240,
      Math.min(...pages.map((item) => item.width)) - 128
    );
    const writableHeight = Math.max(
      240,
      Math.min(...pages.map((item) => item.height)) - 144
    );
    flowLayer.style.top = `${Math.max(0, Math.round((page.height - writableHeight) / 2))}px`;
    flowEditor.setLayout(writableWidth, writableHeight, currentIndex);
    applyZoom();
  }

  async function getPdfDocument(background, suppliedBytes = null) {
    const reference = pdfReference(background);
    const existing = pdfDocuments.get(reference.key);
    if (existing) return existing.promise;

    const entry = { task: null, document: null, promise: null, worker: null, port: null };
    entry.promise = (async () => {
      let source = suppliedBytes;
      if (source == null) {
        if (typeof options.readPdf !== 'function') {
          throw new Error('PDF 底版不可用');
        }
        source = await options.readPdf(reference.value);
      }
      if (destroyed) throw new DOMException('Destroyed', 'AbortError');
      const [pdfjs, { default: pdfWorkerUrl }, { CanvasPdfBinaryDataFactory }] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
        import('./pdf-assets.mjs')
      ]);
      if (destroyed || options.signal?.aborted) throw new DOMException('Destroyed', 'AbortError');
      const data = copyPdfBytes(source);
      // 显式模块 Worker 避免 file:// 下 PDF.js 改用被应用 CSP 拦截的 blob Worker。
      entry.port = new Worker(pdfWorkerUrl, { type: 'module' });
      entry.worker = new pdfjs.PDFWorker({ port: entry.port });
      entry.task = pdfjs.getDocument({
        BinaryDataFactory: CanvasPdfBinaryDataFactory,
        useWorkerFetch: false,
        isEvalSupported: false,
        enableXfa: false,
        data,
        worker: entry.worker
      });
      entry.document = await entry.task.promise;
      return entry.document;
    })().catch(async (error) => {
      pdfDocuments.delete(reference.key);
      try {
        await entry.task?.destroy();
      } catch {
        // Ignore cleanup failures while propagating the load error.
      } finally {
        entry.worker?.destroy();
        entry.port?.terminate();
      }
      throw error;
    });
    pdfDocuments.set(reference.key, entry);
    return entry.promise;
  }

  async function renderPdfBackground(background, width, height, density = 1) {
    const reference = pdfReference(background);
    const cacheKey = `${reference.key}:${background.page}:${width}x${height}:${density}`;
    const existing = backgroundCache.get(cacheKey);
    if (existing) return existing;

    const promise = (async () => {
      const documentProxy = await getPdfDocument(background);
      if (destroyed || options.signal?.aborted) throw new DOMException('Destroyed', 'AbortError');
      if (background.page > documentProxy.numPages) {
        throw new Error(`PDF 第 ${background.page} 页不可用`);
      }
      const pdfPage = await documentProxy.getPage(background.page);
      let renderTask = null;
      try {
        if (destroyed || options.signal?.aborted) throw new DOMException('Destroyed', 'AbortError');
        const baseViewport = pdfPage.getViewport({ scale: 1 });
        let scale = Math.max(width / baseViewport.width, height / baseViewport.height) * density;
        const estimate = baseViewport.width * baseViewport.height * scale * scale;
        if (estimate > MAX_CANVAS_PIXELS) {
          scale *= Math.sqrt(MAX_CANVAS_PIXELS / estimate);
        }
        const renderViewport = pdfPage.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.className = 'canvas-note-cached-background';
        canvas.width = Math.max(1, Math.floor(renderViewport.width));
        canvas.height = Math.max(1, Math.floor(renderViewport.height));
        const context = canvas.getContext('2d', { alpha: false });
        if (!context) throw new Error('Canvas rendering is unavailable.');
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        renderTask = pdfPage.render({
          canvasContext: context,
          viewport: renderViewport,
          transform: null
        });
        renderTasks.add(renderTask);
        let timeout = 0;
        try {
          await Promise.race([
            renderTask.promise,
            new Promise((_, reject) => {
              timeout = setTimeout(() => {
                try { renderTask.cancel(); } catch { /* ignore */ }
                reject(new Error('PDF 底版渲染超时'));
              }, 10000);
            })
          ]);
        } finally {
          if (timeout) clearTimeout(timeout);
        }
        return canvas;
      } finally {
        if (renderTask) renderTasks.delete(renderTask);
        try {
          pdfPage.cleanup();
        } catch {
          // PDF.js may already have cleaned the page.
        }
      }
    })().catch((error) => {
      if (backgroundCache.get(cacheKey) === promise) backgroundCache.delete(cacheKey);
      throw error;
    });
    backgroundCache.set(cacheKey, promise);
    // This cache belongs to the editor; retain only nearby page renders, not every
    // visited page and zoom level. In-flight consumers retain their own promise.
    while (backgroundCache.size > 4) backgroundCache.delete(backgroundCache.keys().next().value);
    return promise;
  }

  function displayDensity(page, scale = zoom) {
    const wanted = Math.max(1, (Number(globalThis.devicePixelRatio) || 1) * scale);
    return Math.min(wanted, Math.sqrt(MAX_CANVAS_PIXELS / (page.width * page.height)));
  }

  async function paintPageBackground(target, page, density = 1) {
    const rendered = page.background.type === 'pdf'
      ? await renderPdfBackground(page.background, page.width, page.height, density) : null;
    if (destroyed) throw new DOMException('Destroyed', 'AbortError');
    target.width = Math.max(1, Math.floor(page.width * density));
    target.height = Math.max(1, Math.floor(page.height * density));
    const context = target.getContext('2d', { alpha: false });
    if (!context) throw new Error('Canvas rendering is unavailable.');
    context.setTransform(target.width / page.width, 0, 0, target.height / page.height, 0, 0);
    const template = page.background.type === 'template' ? page.background.template : 'blank';
    drawTemplate(context, page.width, page.height, template);
    if (!rendered) return;
    context.save();
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(rendered, 0, 0, page.width, page.height);
    context.restore();
  }

  async function paintVisibleBackground() {
    const revision = ++backgroundRevision;
    const page = currentPage();
    try {
      const rendered = document.createElement('canvas');
      await paintPageBackground(rendered, page, displayDensity(page));
      if (destroyed || revision !== backgroundRevision || currentPage().id !== page.id) return;
      backgroundElement.width = rendered.width;
      backgroundElement.height = rendered.height;
      backgroundElement.getContext('2d', { alpha: false }).drawImage(rendered, 0, 0);
    } catch (error) {
      if (destroyed || revision !== backgroundRevision || isCancellation(error)) return;
      const context = backgroundElement.getContext('2d', { alpha: false });
      if (context) {
        context.setTransform(backgroundElement.width / currentPage().width, 0, 0, backgroundElement.height / currentPage().height, 0, 0);
        drawTemplate(
          context,
          currentPage().width,
          currentPage().height,
          'blank'
        );
      }
      reportError(error?.message || 'PDF 底版渲染失败');
    }
  }

  // Flow text plus annotation objects on a transparent canvas at `density`.
  // Also returns the text runs of floating text objects for the PDF text layer.
  async function renderInkLayer(page, pageIndex, density = 1) {
    const layer = document.createElement('canvas');
    layer.width = Math.max(1, Math.round(page.width * density));
    layer.height = Math.max(1, Math.round(page.height * density));
    const context = layer.getContext('2d');
    if (!context) throw new Error('Canvas rendering is unavailable.');
    context.drawImage(await flowEditor.renderPage(pageIndex, page.width, page.height, density), 0, 0, layer.width, layer.height);
    const objectCanvas = new StaticCanvas(document.createElement('canvas'), {
      width: page.width, height: page.height, enableRetinaScaling: false, renderOnAddRemove: false
    });
    const texts = [];
    try {
      await objectCanvas.loadFromJSON({ objects: cloneJson(page.objects) }, undefined, { signal: uiAbort.signal });
      if (destroyed) throw new DOMException('Destroyed', 'AbortError');
      context.drawImage(objectCanvas.toCanvasElement(density), 0, 0, layer.width, layer.height);
      for (const object of objectCanvas.getObjects()) texts.push(...objectTextRuns(object));
    } finally {
      await objectCanvas.dispose();
    }
    return { canvas: layer, texts };
  }

  async function renderPagePreview(page, pageIndex, scale) {
    const composite = document.createElement('canvas');
    await paintPageBackground(composite, page, displayDensity(page, scale));
    const context = composite.getContext('2d');
    const { canvas } = await renderInkLayer(page, pageIndex, displayDensity(page, scale));
    context.drawImage(canvas, 0, 0, page.width, page.height);
    composite.style.width = '100%';
    composite.style.height = '100%';
    composite.setAttribute('aria-hidden', 'true');
    return composite;
  }

  async function loadCurrentPage() {
    if (destroyed) return;
    const page = currentPage();
    restoring = true;
    loadedPageId = null;
    // Loading replaces every object, including an unfinished shape preview.
    shapeDraft = null;
    if (textTimer) {
      clearTimeout(textTimer);
      textTimer = 0;
    }
    fabricCanvas.discardActiveObject();
    setPageDimensions(page);
    try {
      await fabricCanvas.loadFromJSON({ objects: cloneJson(page.objects) }, undefined, { signal: uiAbort.signal });
    } catch {
      if (destroyed || options.signal?.aborted) return;
      fabricCanvas.remove(...fabricCanvas.getObjects());
      reportError('部分画布对象无法恢复');
    } finally {
      restoring = false;
    }
    if (destroyed || options.signal?.aborted) return;
    loadedPageId = page.id;
    applyMode();
    await paintVisibleBackground();
    updateControls();
    continuousPages.reveal();
    reportVisiblePage();
  }

  async function switchPage(nextIndex) {
    if (
      destroyed
      || !Number.isInteger(nextIndex)
      || nextIndex < 0
      || nextIndex >= pages.length
      || nextIndex === currentIndex
    ) {
      return;
    }
    flushPendingText();
    captureCurrentObjects();
    clearDeleteConfirmation();
    await flowEditor.flush();
    currentIndex = nextIndex;
    await loadCurrentPage();
  }

  async function undo() {
    flushPendingText();
    if (tool === 'flow-text') {
      flowEditor.undo();
      updateControls();
      emitChange();
      return;
    }
    const page = currentPage();
    if (page.historyIndex <= 0) return;
    page.historyIndex -= 1;
    applySnapshot(page, JSON.parse(page.history[page.historyIndex]));
    await loadCurrentPage();
    emitChange();
  }

  async function redo() {
    flushPendingText();
    if (tool === 'flow-text') {
      flowEditor.redo();
      updateControls();
      emitChange();
      return;
    }
    const page = currentPage();
    if (page.historyIndex >= page.history.length - 1) return;
    page.historyIndex += 1;
    applySnapshot(page, JSON.parse(page.history[page.historyIndex]));
    await loadCurrentPage();
    emitChange();
  }

  function applyStyleToSelection(record = true, fillChanged = false) {
    const active = fabricCanvas.getActiveObjects();
    let changed = false;
    for (const object of active) {
      // The fill toggle must not restyle strokes or text that happen to be selected too.
      if (fillChanged && !CLOSED_SHAPE_KINDS.includes(object.canvasKind)) continue;
      let objectChanged = false;
      if (object.canvasKind === 'text') {
        object.set({ fill: style.color });
        objectChanged = true;
      } else if (isPressureStroke(object)) {
        // The width of a pressure stroke is baked into its outline; only recolor it.
        object.set({ fill: style.color });
        objectChanged = true;
      } else if (object.canvasKind === 'highlight') {
        object.set({
          stroke: rgba(style.color, 0.28),
          strokeWidth: Math.max(8, Number(style.width) * 4)
        });
        objectChanged = true;
      } else if (CLOSED_SHAPE_KINDS.includes(object.canvasKind)) {
        if (fillChanged) {
          // Toggling fill keeps the shape's own outline and tints with its stroke colour.
          const color = typeof object.stroke === 'string' ? object.stroke : style.color;
          object.set({ fill: shapeFill(color, style.filled, rgba) });
        } else {
          // Recolouring keeps each shape's own fill state.
          object.set({
            stroke: style.color,
            strokeWidth: Math.max(1, Number(style.width)),
            fill: shapeFill(style.color, isShapeFilled(object), rgba)
          });
        }
        objectChanged = true;
      } else if (object.canvasKind === 'pen' || object.canvasKind === 'line'
        || object.canvasKind === 'arrow') {
        object.set({
          stroke: style.color,
          strokeWidth: Math.max(1, Number(style.width))
        });
        objectChanged = true;
      }
      if (objectChanged) {
        object.setCoords();
        changed = true;
      }
    }
    if (changed) {
      fabricCanvas.requestRenderAll();
      if (record) pushHistory();
    }
  }

  function createTextObject(text, point) {
    const object = new IText(text, {
      left: point.x,
      top: point.y,
      originX: 'left',
      originY: 'top',
      fill: style.color,
      fontFamily: 'sans-serif',
      fontSize: 18,
      selectable: true,
      evented: true,
      canvasKind: 'text'
    });
    fabricCanvas.add(object);
    fabricCanvas.setActiveObject(object);
    return object;
  }

  function addText(event) {
    const point = fabricCanvas.getScenePoint(event);
    const object = createTextObject('输入文字', point);
    object.enterEditing();
    object.selectAll();
    fabricCanvas.requestRenderAll();
    pushHistory();
  }

  function addPastedText(text) {
    const value = String(text || '').replace(/\r\n?/g, '\n');
    if (!value) return;
    const page = currentPage();
    const object = createTextObject(value, {
      x: Math.max(24, page.width * 0.2),
      y: Math.max(24, page.height * 0.2)
    });
    object.set({
      left: Math.min(object.left, Math.max(24, page.width - object.getScaledWidth() - 24)),
      top: Math.min(object.top, Math.max(24, page.height - object.getScaledHeight() - 24))
    });
    object.setCoords();
    // Like images and attachments, a pasted box must stay movable whatever tool was active.
    if (tool !== 'select') {
      tool = 'select';
      applyMode();
      fabricCanvas.setActiveObject(object);
    }
    fabricCanvas.requestRenderAll();
    pushHistory();
  }

  async function addAttachmentFile(file) {
    if (!file) return;
    if (!Number.isFinite(file.size) || file.size <= 0) throw new Error('选择的附件文件为空');
    const dataUrl = await readFileDataUrl(file);
    if (destroyed) return;
    const page = currentPage();
    const name = file.name || '附件';
    const object = new IText(`📎 ${name}`, {
      left: Math.max(24, page.width * 0.2), top: Math.max(24, page.height * 0.2),
      originX: 'left', originY: 'top', fill: '#2563eb', backgroundColor: '#eff6ff',
      padding: 8, fontFamily: 'sans-serif', fontSize: 16,
      selectable: true, evented: true, canvasKind: 'attachment', name,
      mimeType: file.type || 'application/octet-stream', size: Math.max(1, file.size), dataUrl
    });
    object.set({
      left: Math.min(object.left, Math.max(24, page.width - object.getScaledWidth() - 24)),
      top: Math.min(object.top, Math.max(24, page.height - object.getScaledHeight() - 24))
    });
    object.setCoords();
    fabricCanvas.add(object);
    tool = 'select';
    applyMode();
    fabricCanvas.setActiveObject(object);
    fabricCanvas.requestRenderAll();
    pushHistory();
  }

  function eraseObject(target, record = true) {
    if (!target) return false;
    fabricCanvas.remove(target);
    fabricCanvas.discardActiveObject();
    if (record) pushHistory();
    return true;
  }

  function startShape(event) {
    cancelShape();
    const start = fabricCanvas.getScenePoint(event);
    shapeDraft = { kind: tool, start, object: null };
  }

  function renderShapeDraft(event) {
    const draft = shapeDraft;
    const end = constrainShapeEnd(
      draft.kind,
      draft.start,
      fabricCanvas.getScenePoint(event),
      Boolean(event?.shiftKey)
    );
    // Paths cannot be reshaped in place, so the preview is rebuilt on every move.
    if (draft.object) fabricCanvas.remove(draft.object);
    draft.object = isShapeLargeEnough(draft.start, end)
      ? createShapeObject(draft.kind, draft.start, end, style, rgba)
      : null;
    if (draft.object) fabricCanvas.add(draft.object);
    fabricCanvas.requestRenderAll();
  }

  function updateShape(event) {
    if (destroyed || restoring || readOnly || tool !== shapeDraft.kind) {
      cancelShape();
      return;
    }
    renderShapeDraft(event);
  }

  function finishShape(event) {
    if (destroyed || restoring || readOnly || tool !== shapeDraft.kind) {
      cancelShape();
      return;
    }
    renderShapeDraft(event);
    const created = shapeDraft.object;
    shapeDraft = null;
    if (created) pushHistory();
  }

  function cancelShape() {
    if (!shapeDraft) return;
    if (shapeDraft.object && !destroyed) {
      fabricCanvas.remove(shapeDraft.object);
      fabricCanvas.requestRenderAll();
    }
    shapeDraft = null;
  }

  async function addImageFile(file) {
    if (!file) return;
    if (!IMAGE_MIME_TYPES.has(file.type)) {
      throw new Error('请选择 JPEG、PNG、GIF 或 WebP 图片');
    }
    if (!Number.isFinite(file.size) || file.size <= 0) {
      throw new Error('选择的图片文件为空');
    }
    const dataUrl = await readFileDataUrl(file);
    if (!isSafeImageDataUrl(dataUrl)) {
      throw new Error('选择的图片数据无效');
    }
    const image = await FabricImage.fromURL(dataUrl);
    if (destroyed) return;
    const page = currentPage();
    const imageWidth = Math.max(1, Number(image.width) || 1);
    const imageHeight = Math.max(1, Number(image.height) || 1);
    const scale = Math.min(
      1,
      (page.width * 0.6) / imageWidth,
      (page.height * 0.6) / imageHeight
    );
    image.set({
      left: (page.width - imageWidth * scale) / 2,
      top: (page.height - imageHeight * scale) / 2,
      originX: 'left',
      originY: 'top',
      scaleX: scale,
      scaleY: scale,
      selectable: true,
      evented: true,
      canvasKind: 'image'
    });
    fabricCanvas.add(image);
    tool = 'select';
    applyMode();
    fabricCanvas.setActiveObject(image);
    fabricCanvas.requestRenderAll();
    pushHistory();
  }

  function blankRuntimePage(template = 'blank', flowAuto = false) {
    return makeRuntimePage({
      id: makeId(),
      width: DEFAULT_WIDTH,
      height: DEFAULT_HEIGHT,
      background: { type: 'template', template },
      objects: [],
      flowAuto
    });
  }

  async function syncFlowPages(requiredCount) {
    if (destroyed) return;
    flushPendingText();
    captureCurrentObjects();
    const requested = Math.max(1, Math.round(Number(requiredCount) || 1));
    const target = requested;
    let changed = false;
    while (pages.length < target) {
      const previous = pages[pages.length - 1];
      const template = previous?.background?.type === 'template'
        ? previous.background.template
        : 'blank';
      pages.push(blankRuntimePage(template, true));
      changed = true;
    }
    for (let index = pages.length - 1; index >= 0 && pages.length > target; index -= 1) {
      const page = pages[index];
      if (!page.flowAuto || page.objects.length || page.background.type !== 'template') continue;
      pages.splice(index, 1);
      if (currentIndex > index) currentIndex -= 1;
      else if (currentIndex === index) currentIndex = Math.max(0, index - 1);
      changed = true;
    }
    if (!changed) return;
    currentIndex = Math.min(currentIndex, pages.length - 1);
    // Pagination can remove the loaded page; finish restoration in the same queue as flush.
    if (currentPage().id !== loadedPageId) await loadCurrentPage();
    else setPageDimensions(currentPage());
    updateControls();
    emitChange();
  }

  async function addPage() {
    flushPendingText();
    captureCurrentObjects();
    clearDeleteConfirmation();
    const flowDocument = tool === 'flow-text' || !!flowEditor.content();
    const insertionAfter = flowDocument
      ? Math.min(pages.length - 1, flowEditor.activePageIndex())
      : currentIndex;
    const sourcePage = pages[insertionAfter] || currentPage();
    const page = blankRuntimePage(
      sourcePage.background.type === 'template'
        ? sourcePage.background.template
        : 'blank'
    );
    pages.splice(insertionAfter + 1, 0, page);
    currentIndex = insertionAfter + 1;
    if (flowDocument) {
      flowEditor.insertPageBreak(page.id);
      await flowEditor.flush();
      const insertedIndex = pages.findIndex((candidate) => candidate.id === page.id);
      if (insertedIndex >= 0) currentIndex = insertedIndex;
    }
    await loadCurrentPage();
    emitChange();
    if (flowDocument) {
      const insertedPageId = page.id;
      enqueue(async () => {
        const index = pages.findIndex((candidate) => candidate.id === insertedPageId);
        if (index < 0 || index === currentIndex) return;
        currentIndex = index;
        await loadCurrentPage();
      });
    }
  }

  async function deletePage() {
    if (pages.length <= 1) return;
    flushPendingText();
    captureCurrentObjects();
    const page = currentPage();
    const destructive = page.objects.length > 0 || page.background.type === 'pdf';
    if (destructive && pendingDeletePageId !== page.id) {
      armDeleteConfirmation(page);
      reportError('当前页包含底版或画布对象，再次点击删除按钮可确认删除；全局正文会重新排版');
      return;
    }
    clearDeleteConfirmation();
    flowEditor.removePageBreak(page.id);
    pages.splice(currentIndex, 1);
    currentIndex = Math.min(currentIndex, pages.length - 1);
    await loadCurrentPage();
    emitChange();
  }

  async function setTemplate(template) {
    if (!TEMPLATE_NAMES.has(template)) return;
    flushPendingText();
    captureCurrentObjects();
    currentPage().background = { type: 'template', template };
    pushHistory();
    await paintVisibleBackground();
  }

  function isPristinePlaceholder() {
    if (pages.length !== 1) return false;
    captureCurrentObjects();
    const page = pages[0];
    return page.objects.length === 0
      && page.background.type === 'template'
      && page.background.template === 'blank';
  }

  async function importPdf() {
    if (typeof options.pickPdf !== 'function' || typeof options.readPdf !== 'function') {
      throw new Error('PDF 导入功能不可用');
    }
    let picked;
    try {
      picked = await options.pickPdf();
    } catch (error) {
      if (isCancellation(error)) return;
      throw error;
    }
    if (!picked) return;
    if (typeof picked.assetId !== 'string' || !ASSET_ID_RE.test(picked.assetId)) {
      throw new Error('选择的 PDF 底版已失效');
    }
    const background = { type: 'pdf', page: 1, assetId: picked.assetId };
    const bytes = await options.readPdf({ assetId: picked.assetId });
    const documentProxy = await getPdfDocument(background, bytes);
    if (destroyed) throw new DOMException('Destroyed', 'AbortError');
    const replacePlaceholder = isPristinePlaceholder();

    const imported = [];
    for (let pageNumber = 1; pageNumber <= documentProxy.numPages; pageNumber += 1) {
      if (destroyed) throw new DOMException('Destroyed', 'AbortError');
      const pdfPage = await documentProxy.getPage(pageNumber);
      const viewportValue = pdfPage.getViewport({ scale: 96 / 72 });
      const dimensions = fitDimensions(viewportValue.width, viewportValue.height);
      const textContent = await pdfPage.getTextContent();
      options.onPdfText?.(picked.assetId, pageNumber, textContent.items.map((item) => item.str ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('').trim());
      imported.push(makeRuntimePage({
        id: makeId(),
        width: dimensions.width,
        height: dimensions.height,
        background: {
          type: 'pdf',
          page: pageNumber,
          assetId: picked.assetId
        },
        objects: []
      }));
    }

    flushPendingText();
    captureCurrentObjects();
    if (replacePlaceholder) {
      pages = imported;
      currentIndex = 0;
    } else {
      const insertionIndex = currentIndex + 1;
      pages.splice(insertionIndex, 0, ...imported);
      currentIndex = insertionIndex;
    }
    suggestedPdfName = safeSuggestedName(picked.name);
    await loadCurrentPage();
    emitChange();
  }

  async function exportPdf() {
    if (typeof options.savePdf !== 'function') {
      throw new Error('PDF 导出功能不可用');
    }
    flushPendingText();
    captureCurrentObjects();
    await flowEditor.flush();
    await syncFlowPages(flowEditor.pageCount());

    const frame = flowEditor.frame();
    const flowRuns = flowEditor.textRuns();
    const exportPages = pages.slice();
    const inkTexts = new Map();
    const bytes = await writeCanvasPdf(exportPages.map((page) => ({
      width: page.width,
      height: page.height,
      ...(page.background.type === 'pdf'
        ? { pdf: { key: pdfReference(page.background).key, pageNumber: page.background.page } }
        : {})
    })), {
      isCancelled: () => destroyed,
      async readSource(key) {
        const page = exportPages.find((item) => item.background.type === 'pdf'
          && pdfReference(item.background).key === key);
        return copyPdfBytes(await options.readPdf(pdfReference(page.background).value));
      },
      async pdfTransform(index) {
        const page = exportPages[index];
        const documentProxy = await getPdfDocument(page.background);
        const pdfPage = await documentProxy.getPage(page.background.page);
        try {
          const viewport = pdfPage.getViewport({ scale: 1 });
          // Page pixels -> PDF.js viewport pixels -> the original page's user space.
          return multiplyMatrix(invertMatrix(viewport.transform), [
            viewport.width / page.width, 0, 0, viewport.height / page.height, 0, 0
          ]);
        } finally {
          try { pdfPage.cleanup(); } catch { /* already cleaned */ }
        }
      },
      async renderImage(index, withBackground) {
        const page = exportPages[index];
        // 2x (192 dpi) keeps handwriting and rendered text sharp when printed.
        const density = Math.min(2, Math.sqrt(MAX_CANVAS_PIXELS / (page.width * page.height)));
        const { canvas: ink, texts } = await renderInkLayer(page, index, density);
        inkTexts.set(index, texts);
        let output = ink;
        if (withBackground) {
          output = document.createElement('canvas');
          output.className = 'canvas-note-export-page';
          await paintPageBackground(output, page, density);
          const context = output.getContext('2d', { alpha: false });
          if (!context) throw new Error('Canvas rendering is unavailable.');
          context.setTransform(1, 0, 0, 1, 0, 0);
          context.drawImage(ink, 0, 0, output.width, output.height);
        } else if (!page.objects.length && !flowEditor.hasContent()) {
          return null;
        }
        return canvasPngBytes(output);
      },
      textRuns(index) {
        const page = exportPages[index];
        const x = Math.max(0, Math.round((page.width - frame.width) / 2));
        const y = Math.max(0, Math.round((page.height - frame.height) / 2));
        return [
          ...flowRuns.filter((run) => run.pageIndex === index).map((run) => ({
            matrix: [1, 0, 0, 1, x + run.x, y + run.y + run.height * 0.8],
            fontSize: run.fontSize,
            width: run.width,
            text: run.text
          })),
          ...(inkTexts.get(index) || [])
        ];
      }
    });
    if (destroyed) throw new DOMException('Destroyed', 'AbortError');
    await options.savePdf(bytes, suggestedPdfName);
  }

  function setBusy(nextBusy) {
    busy = Boolean(nextBusy);
    flowEditor.setBusy(busy);
    if (busy) fabricCanvas.getActiveObject()?.exitEditing?.();
    if (fabricContainer) {
      fabricContainer.style.pointerEvents = busy || readOnly || tool === 'flow-text' ? 'none' : 'auto';
    }
    flowLayer.style.pointerEvents = busy || readOnly || tool !== 'flow-text' ? 'none' : 'auto';
    updateControls();
  }

  function enqueue(action) {
    operationQueue = operationQueue
      .then(async () => {
        if (destroyed) return;
        return action();
      })
      .catch((error) => {
        if (!destroyed && !isCancellation(error)) {
          reportError(error?.message || '画布操作失败');
        }
      });
    return operationQueue;
  }

  function enqueueBusy(action) {
    if (busy) return operationQueue;
    setBusy(true);
    return enqueue(async () => {
      try {
        await action();
      } finally {
        setBusy(false);
      }
    });
  }

  fabricCanvas.on('selection:created', updateControls);
  fabricCanvas.on('selection:updated', updateControls);
  fabricCanvas.on('selection:cleared', updateControls);
  // Dragging the eraser removes every object it passes; one history step per gesture.
  let erasing = false;
  let erasedDuringGesture = false;
  fabricCanvas.on('mouse:down', (event) => {
    if (destroyed || restoring || busy || readOnly) return;
    if (tool === 'text' && !event.target) addText(event.e);
    else if (SHAPE_KINDS.includes(tool)) startShape(event.e);
    else if (tool === 'eraser') {
      erasing = true;
      erasedDuringGesture = eraseObject(event.target, false);
    }
  });
  fabricCanvas.on('mouse:move', (event) => {
    if (shapeDraft) {
      updateShape(event.e);
      return;
    }
    if (!erasing || tool !== 'eraser' || destroyed || restoring || busy || readOnly) return;
    if (eraseObject(event.target, false)) erasedDuringGesture = true;
  });
  fabricCanvas.on('mouse:up', (event) => {
    if (shapeDraft) {
      finishShape(event.e);
      return;
    }
    if (!erasing) return;
    erasing = false;
    if (erasedDuringGesture && !destroyed && !restoring) pushHistory();
    erasedDuringGesture = false;
  });
  fabricCanvas.on('mouse:dblclick', (event) => {
    const object = event.target;
    if (!object || object.canvasKind !== 'attachment' || typeof object.dataUrl !== 'string') return;
    try {
      if (!downloadAttachment({
        getAttribute: () => object.dataUrl,
        dataset: { name: object.name || '附件' }
      })) reportError('附件无法下载');
    } catch {
      reportError('附件无法下载');
    }
  });
  // Draw-and-hold: a pen stroke that ends with the pointer held still is recognised
  // as a shape. Points are tracked here because a pressure stroke's Path is an
  // outline, not the centre line the recogniser needs.
  let penGesture = null;
  const gestureDocument = annotationElement.ownerDocument || document;
  fabricCanvas.upperCanvasEl?.addEventListener('pointerdown', (event) => {
    penGesture = null;
    if (tool !== 'pen' || readOnly || busy || destroyed || event.button > 0) return;
    penGesture = {
      pointerId: event.pointerId,
      points: [fabricCanvas.getScenePoint(event)],
      anchor: { x: event.clientX, y: event.clientY },
      lastMoveAt: performance.now()
    };
  }, { capture: true, signal: uiAbort.signal });
  gestureDocument.addEventListener('pointermove', (event) => {
    if (!penGesture || event.pointerId !== penGesture.pointerId) return;
    penGesture.points.push(fabricCanvas.getScenePoint(event));
    if (Math.hypot(event.clientX - penGesture.anchor.x, event.clientY - penGesture.anchor.y) > SHAPE_HOLD_TOLERANCE) {
      penGesture.anchor = { x: event.clientX, y: event.clientY };
      penGesture.lastMoveAt = performance.now();
    }
  }, { capture: true, signal: uiAbort.signal });
  gestureDocument.addEventListener('pointercancel', () => {
    penGesture = null;
  }, { capture: true, signal: uiAbort.signal });

  function takeHeldPenPoints() {
    const gesture = penGesture;
    penGesture = null;
    if (!gesture || performance.now() - gesture.lastMoveAt < SHAPE_HOLD_MS) return null;
    return gesture.points;
  }

  // Replaces a just-drawn pen stroke with its recognised shape. The stroke is
  // recorded first, so undo turns the shape back into the original ink.
  function replaceWithRecognizedShape(path, points) {
    const shape = createRecognizedShape(
      recognizeShape(points),
      { ...style, filled: false },
      rgba
    );
    if (!shape) return false;
    pushHistory();
    fabricCanvas.remove(path);
    fabricCanvas.add(shape);
    fabricCanvas.requestRenderAll();
    pushHistory();
    return true;
  }

  fabricCanvas.on('path:created', (event) => {
    if (destroyed || restoring || !event.path) {
      penGesture = null;
      return;
    }
    event.path.set({
      canvasKind: tool === 'highlight' ? 'highlight' : 'pen',
      selectable: false,
      evented: false
    });
    const heldPoints = tool === 'pen' ? takeHeldPenPoints() : null;
    if (heldPoints && replaceWithRecognizedShape(event.path, heldPoints)) return;
    pushHistory();
  });
  fabricCanvas.on('object:modified', () => {
    if (!destroyed && !restoring) pushHistory();
  });
  fabricCanvas.on('text:changed', () => {
    if (destroyed || restoring) return;
    if (textTimer) clearTimeout(textTimer);
    textTimer = setTimeout(() => {
      textTimer = 0;
      pushHistory();
    }, 300);
  });
  fabricCanvas.on('text:editing:exited', () => {
    if (destroyed || restoring) return;
    if (textTimer) {
      clearTimeout(textTimer);
      textTimer = 0;
    }
    pushHistory();
  });

  for (const [name, button] of toolButtons) {
    button.addEventListener('click', () => {
      if (name === 'image') {
        setTool('select');
        imageInput.value = '';
        imageInput.click();
      } else {
        setTool(name);
      }
    }, { signal: uiAbort.signal });
  }
  // The picker fires `input` continuously while dragging; record one history step on `change`.
  colorInput.addEventListener('input', () => {
    style = { ...style, color: colorInput.value };
    if (fabricCanvas.isDrawingMode) brushStyle();
    applyStyleToSelection(false);
  }, { signal: uiAbort.signal });
  colorInput.addEventListener('change', () => {
    if (destroyed || readOnly) return;
    style = { ...style, color: colorInput.value };
    applyStyleToSelection(false);
    pushHistory();
  }, { signal: uiAbort.signal });
  widthSelect.addEventListener('change', () => {
    style = { ...style, width: Math.max(1, Number(widthSelect.value) || 1) };
    if (fabricCanvas.isDrawingMode) brushStyle();
    applyStyleToSelection();
  }, { signal: uiAbort.signal });
  fillButton.addEventListener('click', () => {
    if (destroyed || readOnly || busy) return;
    const selectedClosed = tool === 'select'
      ? fabricCanvas.getActiveObjects().filter(object => CLOSED_SHAPE_KINDS.includes(object.canvasKind))
      : [];
    // With shapes selected the toggle flips them; it also becomes the default for new shapes.
    const current = selectedClosed.length ? selectedClosed.every(isShapeFilled) : style.filled;
    style = { ...style, filled: !current };
    if (selectedClosed.length) applyStyleToSelection(true, true);
    updateControls();
  }, { signal: uiAbort.signal });
  undoButton.addEventListener('click', () => enqueueBusy(undo), { signal: uiAbort.signal });
  redoButton.addEventListener('click', () => enqueueBusy(redo), { signal: uiAbort.signal });
  templateSelect.addEventListener('change', () => {
    const template = templateSelect.value;
    enqueueBusy(() => setTemplate(template));
  }, { signal: uiAbort.signal });
  importButton.addEventListener('click', () => enqueueBusy(importPdf), {
    signal: uiAbort.signal
  });
  exportButton.addEventListener('click', () => enqueueBusy(exportPdf), {
    signal: uiAbort.signal
  });
  attachmentButton.addEventListener('click', () => {
    if (readOnly || busy) return;
    attachmentInput.value = '';
    attachmentInput.click();
  }, { signal: uiAbort.signal });
  previousButton.addEventListener('click', () => {
    enqueueBusy(() => switchPage(currentIndex - 1));
  }, { signal: uiAbort.signal });
  nextButton.addEventListener('click', () => {
    enqueueBusy(() => switchPage(currentIndex + 1));
  }, { signal: uiAbort.signal });
  addPageButton.addEventListener('click', () => enqueueBusy(addPage), { signal: uiAbort.signal });
  deletePageButton.addEventListener('click', () => enqueueBusy(deletePage), {
    signal: uiAbort.signal
  });
  viewport.addEventListener('wheel', (event) => {
    if (event.defaultPrevented) return;
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
      if (event.deltaY) setZoom(zoom * Math.exp(-event.deltaY * unit * 0.002));
      return;
    }
    // Some drivers already map Shift to deltaX; only remap a vertical-only wheel.
    const horizontal = event.shiftKey && event.deltaX === 0;
    const dx = horizontal ? event.deltaY : event.deltaX;
    const dy = horizontal ? 0 : event.deltaY;
    const unitX = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientWidth : 1;
    const unitY = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
    const left = viewport.scrollLeft;
    const top = viewport.scrollTop;
    viewport.scrollLeft = Math.max(0, Math.min(viewport.scrollWidth - viewport.clientWidth, left + dx * unitX));
    viewport.scrollTop = Math.max(0, Math.min(viewport.scrollHeight - viewport.clientHeight, top + dy * unitY));
    // Leave boundary/no-overflow events available for normal ancestor scrolling.
    if (viewport.scrollLeft !== left || viewport.scrollTop !== top) event.preventDefault();
  }, { passive: false, signal: uiAbort.signal });
  zoomOutButton.addEventListener('click', () => setZoom(zoom - 0.25), { signal: uiAbort.signal });
  zoomInButton.addEventListener('click', () => setZoom(zoom + 0.25), { signal: uiAbort.signal });
  zoomResetButton.addEventListener('click', () => setZoom(1), { signal: uiAbort.signal });
  zoomFitButton.addEventListener('click', () => setZoom(zoom, true), { signal: uiAbort.signal });
  let resizeFrame = 0;
  let viewportWidth = -1;
  const resizeObserver = globalThis.ResizeObserver ? new globalThis.ResizeObserver(([entry]) => {
    const width = entry.contentRect.width;
    if (width === viewportWidth) return;
    viewportWidth = width;
    if (resizeFrame) globalThis.cancelAnimationFrame(resizeFrame);
    resizeFrame = globalThis.requestAnimationFrame(() => {
      resizeFrame = 0;
      if (fitWidth) applyZoom();
    });
  }) : null;
  resizeObserver?.observe(viewport);
  // Report the page the reader is looking at; ancestor scrolling moves it too.
  let visibleFrame = 0;
  let reportedVisiblePage = 0;
  function visiblePage() {
    if (destroyed || !pages.length) return 1;
    const clip = visibleRect(viewport);
    const index = clip ? continuousPages.visibleIndex(clip) : -1;
    return (index >= 0 ? index : currentIndex) + 1;
  }
  function reportVisiblePage() {
    if (visibleFrame || destroyed || typeof options.onVisiblePage !== 'function') return;
    visibleFrame = globalThis.requestAnimationFrame(() => {
      visibleFrame = 0;
      if (destroyed) return;
      const page = visiblePage();
      // Nothing is being read off screen; report again once the canvas is back in view.
      if (!visibleRect(viewport)) { reportedVisiblePage = 0; return; }
      if (page === reportedVisiblePage) return;
      reportedVisiblePage = page;
      try { options.onVisiblePage(page); } catch { /* Consumer callbacks must not break the editor. */ }
    });
  }
  document.addEventListener('scroll', reportVisiblePage, { capture: true, passive: true, signal: uiAbort.signal });
  globalThis.addEventListener?.('resize', reportVisiblePage, { passive: true, signal: uiAbort.signal });
  imageInput.addEventListener('change', () => {
    const file = imageInput.files?.[0] || null;
    imageInput.value = '';
    if (file) enqueueBusy(() => addImageFile(file));
  }, { signal: uiAbort.signal });
  attachmentInput.addEventListener('change', () => {
    const file = attachmentInput.files?.[0] || null;
    attachmentInput.value = '';
    if (file) enqueueBusy(() => addAttachment(file));
  }, { signal: uiAbort.signal });
  root.addEventListener('paste', (event) => {
    if (destroyed || busy || readOnly) return;
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement) return;
    if (tool === 'flow-text' && target instanceof Element && target.closest('.canvas-flow-layer')) return;
    if (fabricCanvas.getActiveObject()?.isEditing) return;
    const clipboard = event.clipboardData;
    if (!clipboard) return;
    // Some sources (e.g. screenshots) expose the file only through clipboard items.
    const file = Array.from(clipboard.files || [])[0]
      || Array.from(clipboard.items || [])
        .map((item) => item.kind === 'file' ? item.getAsFile() : null)
        .find(Boolean);
    if (file) {
      event.preventDefault();
      enqueueBusy(() => IMAGE_MIME_TYPES.has(file.type) ? addImageFile(file) : addAttachmentFile(file));
      return;
    }
    const text = clipboard.getData('text/plain') || '';
    if (text) {
      event.preventDefault();
      // In global-text mode the paste belongs to the flow document, never a floating text box.
      if (tool === 'flow-text') {
        if (!flowEditor.insertText(text)) reportError('无法粘贴到全局文本');
        return;
      }
      enqueueBusy(() => { addPastedText(text); });
    }
  }, { capture: true, signal: uiAbort.signal });
  // Attachment cards live in the flow layer, which is click-through unless
  // text editing is active; hit-test them explicitly in the select tool.
  root.addEventListener('click', (event) => {
    if (destroyed || busy || event.button !== 0) return;
    const direct = event.target instanceof Element
      ? event.target.closest('.canvas-flow-attachment') : null;
    let link = direct;
    if (!link && tool === 'select') {
      // pointer-events:none elements are invisible to elementsFromPoint, so compare rectangles.
      link = Array.from(flowLayer.querySelectorAll('.canvas-flow-attachment')).find((element) => {
        const rect = element.getBoundingClientRect();
        return event.clientX >= rect.left && event.clientX <= rect.right
          && event.clientY >= rect.top && event.clientY <= rect.bottom;
      }) || null;
      // Annotation objects drawn over the card keep priority.
      if (link && (fabricCanvas.getActiveObject() || fabricCanvas.findTarget(event)?.target)) link = null;
    }
    if (!link) return;
    event.preventDefault();
    try {
      if (!downloadAttachment(link)) reportError('附件无法下载');
    } catch {
      reportError('附件无法下载');
    }
  }, { signal: uiAbort.signal });
  root.addEventListener('keydown', (event) => {
    if (destroyed || busy || readOnly) return;
    const target = event.target;
    if (
      target instanceof HTMLInputElement
      || target instanceof HTMLSelectElement
      || target instanceof HTMLTextAreaElement
      || target instanceof Element && target.closest('.canvas-flow-layer')
    ) {
      return;
    }
    const active = fabricCanvas.getActiveObject();
    if (active?.isEditing) return;
    const shortcut = event.ctrlKey || event.metaKey;
    if (shortcut && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      enqueueBusy(event.shiftKey ? redo : undo);
    } else if (shortcut && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      enqueueBusy(redo);
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      const selected = fabricCanvas.getActiveObjects();
      if (!selected.length) return;
      event.preventDefault();
      for (const object of selected) fabricCanvas.remove(object);
      fabricCanvas.discardActiveObject();
      pushHistory();
    }
  }, { signal: uiAbort.signal });

  applyMode();
  operationQueue = loadCurrentPage();

  return {
    setDisabled(value) {
      readOnly = Boolean(value);
      fabricCanvas.discardActiveObject();
      applyMode();
    },
    async activePage() {
      await operationQueue;
      return currentIndex + 1;
    },
    visiblePage,
    visibleArea() {
      const clip = destroyed ? null : visibleRect(viewport);
      return clip ? (clip.bottom - clip.top) * (clip.right - clip.left) : 0;
    },
    view() {
      return { layout: layoutSelect.value, fitWidth, zoom, scrollTop: viewport.scrollTop, scrollLeft: viewport.scrollLeft };
    },
    async restoreView(view) {
      await operationQueue;
      if (destroyed) return;
      fitWidth = view.fitWidth;
      zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, view.zoom));
      applyZoom();
      if (layoutSelect.value !== view.layout) { layoutSelect.value = view.layout; applyLayout(); }
      viewport.scrollTop = view.scrollTop;
      viewport.scrollLeft = view.scrollLeft;
    },
    async showPage(page) {
      await operationQueue;
      if (destroyed || !Number.isInteger(page) || page < 1 || page > pages.length || page === currentIndex + 1) return;
      await enqueueBusy(() => switchPage(page - 1));
    },
    pageElement() {
      return pageShell;
    },
    async capturePages({ firstPageOnly = false, thumbnailWidth, pageLimit, pageStart = 1, includeImages = true } = {}) {
      await operationQueue;
      flushPendingText();
      captureCurrentObjects();
      await flowEditor.flush();
      await operationQueue;
      const capture = operationQueue.then(async () => {
        if (destroyed || options.signal?.aborted) throw new DOMException('Destroyed', 'AbortError');
        setBusy(true);
        try {
          const result = [];
          if (!Number.isInteger(pageStart) || pageStart < 1 || pageStart > pages.length
            || (pageLimit !== undefined && (!Number.isInteger(pageLimit) || pageLimit < 1))) {
            throw new RangeError('Invalid canvas page range');
          }
          const offset = pageStart - 1;
          const selected = pages.slice(offset, pageLimit === undefined ? undefined : offset + pageLimit);
          for (let index = 0; index < (firstPageOnly ? Math.min(1, selected.length) : selected.length); index += 1) {
            if (destroyed || options.signal?.aborted) throw new DOMException('Destroyed', 'AbortError');
            const pageIndex = offset + index;
            const page = pages[pageIndex];
            const text = pageLimit === undefined ? undefined : flowEditor.pageText(pageIndex);
            if (!includeImages) {
              result.push({ pageId: page.id, dataUrl: '', text });
              continue;
            }
            const composite = document.createElement('canvas');
            await paintPageBackground(composite, page);
            const context = composite.getContext('2d');
            context.drawImage(await flowEditor.renderPage(pageIndex, page.width, page.height), 0, 0);
            const objectCanvas = new StaticCanvas(document.createElement('canvas'), {
              width: page.width, height: page.height, enableRetinaScaling: false, renderOnAddRemove: false
            });
            try {
              await objectCanvas.loadFromJSON({ objects: cloneJson(page.objects) }, undefined, { signal: uiAbort.signal });
              if (destroyed) throw new DOMException('Destroyed', 'AbortError');
              objectCanvas.renderAll();
              context.drawImage(objectCanvas.lowerCanvasEl, 0, 0);
              let output = composite;
              if (thumbnailWidth) {
                output = document.createElement('canvas');
                output.width = thumbnailWidth;
                output.height = Math.round(page.height * thumbnailWidth / page.width);
                output.getContext('2d').drawImage(composite, 0, 0, output.width, output.height);
              }
              result.push({ pageId: page.id, dataUrl: output.toDataURL('image/png'), ...(text !== undefined ? { text } : {}) });
            } finally {
              await objectCanvas.dispose();
            }
          }
          return result;
        } finally {
          if (!destroyed) setBusy(false);
        }
      });
      operationQueue = capture.then(() => {}, () => {});
      return capture;
    },
    content() {
      if (!destroyed) {
        flushPendingText();
        captureCurrentObjects();
      }
      return cloneJson(outputContent());
    },
    hasContent() {
      if (!destroyed) {
        flushPendingText();
        captureCurrentObjects();
      }
      if (flowEditor.hasContent()) return true;
      return pages.length > 1 || pages.some((page) => {
        return page.objects.length > 0
          || page.background.type === 'pdf'
          || (
            page.background.type === 'template'
            && page.background.template !== 'blank'
          );
      });
    },
    focus() {
      if (destroyed) return;
      if (tool === 'flow-text') {
        flowEditor.focus();
        return;
      }
      const target = fabricCanvas.upperCanvasEl || viewport || root;
      target.focus();
    },
    destroy() {
      if (destroyPromise) return destroyPromise;
      flushPendingText();
      captureCurrentObjects();
      destroyed = true;
      backgroundRevision++;
      if (backgroundTimer) clearTimeout(backgroundTimer);
      continuousPages.destroy();
      uiAbort.abort();
      resizeObserver?.disconnect();
      if (resizeFrame) globalThis.cancelAnimationFrame(resizeFrame);
      if (visibleFrame) globalThis.cancelAnimationFrame(visibleFrame);
      clearDeleteConfirmation();
      flowEditor.destroy();
      for (const task of renderTasks) {
        try {
          task.cancel();
        } catch {
          // Rendering may already have completed.
        }
      }
      root.remove();
      destroyPromise = (async () => {
        const pdfCleanup = Promise.allSettled(Array.from(pdfDocuments.values(), async (entry) => {
          try { await entry.task?.destroy(); }
          finally { entry.worker?.destroy(); entry.port?.terminate(); }
        }));
        try {
          await operationQueue;
        } catch {
          // The queue reports its own operation failures.
        }
        await Promise.allSettled(Array.from(backgroundCache.values()));
        await pdfCleanup;
        try {
          await fabricCanvas.dispose();
        } catch {
          // Fabric may already be disposed after a failed initialization.
        }
        backgroundCache.clear();
        pdfDocuments.clear();
        renderTasks.clear();
      })();
      return destroyPromise;
    },
    async flush() {
      await operationQueue;
      if (!destroyed) {
        flushPendingText();
        captureCurrentObjects();
        await flowEditor.flush();
        await operationQueue;
        captureCurrentObjects();
      }
      return cloneJson(outputContent());
    }
  };
}
