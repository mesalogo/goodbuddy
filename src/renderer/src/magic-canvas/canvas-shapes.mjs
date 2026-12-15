// Geometric shapes drawn by dragging: line, arrow, rectangle and ellipse.
import { Ellipse, Path, Polygon, Rect } from 'fabric';

// Shapes offered by the drag tool. Polygons only come from shape recognition.
export const SHAPE_KINDS = Object.freeze(['line', 'arrow', 'rectangle', 'ellipse']);
export const ALL_SHAPE_KINDS = Object.freeze([...SHAPE_KINDS, 'polygon']);
export const CLOSED_SHAPE_KINDS = Object.freeze(['rectangle', 'ellipse', 'polygon']);
export const SHAPE_LABELS = Object.freeze({
  line: '直线',
  arrow: '箭头',
  rectangle: '矩形',
  ellipse: '椭圆'
});
// Fill reuses the stroke colour at this opacity so text and ink stay readable underneath.
export const SHAPE_FILL_ALPHA = 0.2;
export const NO_FILL = 'transparent';
// Below this extent in both directions a drag is treated as a stray click.
const MIN_EXTENT = 3;

function round(value) {
  return Math.round(value * 100) / 100;
}

/**
 * Resolve a drag into the end point actually used. With `constrain`
 * (Shift), lines snap to 45° steps and closed shapes become square/circular.
 */
export function constrainShapeEnd(kind, start, end, constrain) {
  if (!constrain) return { x: end.x, y: end.y };
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (kind === 'line' || kind === 'arrow') {
    const length = Math.hypot(dx, dy);
    const step = Math.PI / 4;
    const angle = Math.round(Math.atan2(dy, dx) / step) * step;
    return {
      x: round(start.x + Math.cos(angle) * length),
      y: round(start.y + Math.sin(angle) * length)
    };
  }
  const size = Math.max(Math.abs(dx), Math.abs(dy));
  return {
    x: start.x + (dx < 0 ? -size : size),
    y: start.y + (dy < 0 ? -size : size)
  };
}

export function isShapeLargeEnough(start, end) {
  return Math.abs(end.x - start.x) >= MIN_EXTENT || Math.abs(end.y - start.y) >= MIN_EXTENT;
}

/** SVG path data for a line, or for an arrow with an open head at `end`. */
export function shapePathData(kind, start, end, width) {
  const x1 = round(start.x);
  const y1 = round(start.y);
  const x2 = round(end.x);
  const y2 = round(end.y);
  const line = `M ${x1} ${y1} L ${x2} ${y2}`;
  if (kind !== 'arrow') return line;
  const length = Math.hypot(x2 - x1, y2 - y1);
  if (!length) return line;
  // The head scales with the stroke but never outgrows half the shaft.
  const head = Math.min(Math.max(10, Number(width) * 4), length / 2);
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const spread = Math.PI / 7;
  const left = {
    x: round(x2 - head * Math.cos(angle - spread)),
    y: round(y2 - head * Math.sin(angle - spread))
  };
  const right = {
    x: round(x2 - head * Math.cos(angle + spread)),
    y: round(y2 - head * Math.sin(angle + spread))
  };
  return `${line} M ${left.x} ${left.y} L ${x2} ${y2} L ${right.x} ${right.y}`;
}

export function shapeFill(color, filled, rgba) {
  return filled ? rgba(color, SHAPE_FILL_ALPHA) : NO_FILL;
}

export function isShapeFilled(object) {
  return typeof object?.fill === 'string' && object.fill !== '' && object.fill !== NO_FILL;
}

function shapeCommon(kind, style) {
  return {
    canvasKind: kind,
    stroke: style.color,
    strokeWidth: Math.max(1, Number(style.width) || 1),
    strokeUniform: true,
    strokeLineCap: 'round',
    strokeLineJoin: 'round',
    originX: 'left',
    originY: 'top',
    selectable: false,
    evented: false
  };
}

/**
 * Build the Fabric object for a dragged shape. `style` is
 * `{ color, width, filled }`; `rgba(hex, alpha)` converts colours.
 */
export function createShapeObject(kind, start, end, style, rgba) {
  const common = shapeCommon(kind, style);
  if (kind === 'line' || kind === 'arrow') {
    return new Path(shapePathData(kind, start, end, common.strokeWidth), {
      ...common,
      fill: NO_FILL
    });
  }
  const left = Math.min(start.x, end.x);
  const top = Math.min(start.y, end.y);
  const width = Math.abs(end.x - start.x);
  const height = Math.abs(end.y - start.y);
  const fill = shapeFill(style.color, style.filled, rgba);
  if (kind === 'ellipse') {
    return new Ellipse({ ...common, left, top, rx: width / 2, ry: height / 2, fill });
  }
  return new Rect({ ...common, left, top, width, height, fill });
}

/**
 * Build the Fabric object for a `recognizeShape` result, drawn in `style`.
 * Returns null for an unknown result.
 */
export function createRecognizedShape(shape, style, rgba) {
  if (!shape) return null;
  if (shape.kind === 'line') {
    return createShapeObject('line', shape.start, shape.end, style, rgba);
  }
  if (shape.kind === 'rectangle' || shape.kind === 'ellipse') {
    return createShapeObject(
      shape.kind,
      { x: shape.left, y: shape.top },
      { x: shape.left + shape.width, y: shape.top + shape.height },
      style,
      rgba
    );
  }
  if (shape.kind === 'polygon' && Array.isArray(shape.points) && shape.points.length >= 3) {
    return new Polygon(shape.points.map(({ x, y }) => ({ x, y })), {
      ...shapeCommon('polygon', style),
      fill: shapeFill(style.color, style.filled, rgba)
    });
  }
  return null;
}
