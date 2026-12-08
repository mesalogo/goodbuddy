/* global Path2D */
import { Path, PencilBrush } from 'fabric';
import { getStroke } from 'perfect-freehand';

const STROKE_OPTIONS = Object.freeze({
  thinning: 0.6,
  smoothing: 0.5,
  streamline: 0.35,
  simulatePressure: false
});

function round(value) {
  return Math.round(value * 100) / 100;
}

function pressureOf(event) {
  const pressure = Number(event?.pressure);
  // Some pens report 0 for the first contact sample; treat that as a light touch.
  return Number.isFinite(pressure) && pressure > 0 ? Math.min(1, pressure) : 0.2;
}

/** Converts sampled [x, y, pressure] points into a closed, filled SVG outline. */
export function pressureStrokePath(points, size, last = true) {
  if (!Array.isArray(points) || !points.length) return '';
  const outline = getStroke(points, { ...STROKE_OPTIONS, size: Math.max(1, Number(size) || 1), last });
  if (outline.length < 3) return '';
  const commands = ['M', round(outline[0][0]), round(outline[0][1]), 'Q'];
  for (let index = 0; index < outline.length; index += 1) {
    const [x0, y0] = outline[index];
    const [x1, y1] = outline[(index + 1) % outline.length];
    commands.push(round(x0), round(y0), round((x0 + x1) / 2), round((y0 + y1) / 2));
  }
  commands.push('Z');
  return commands.join(' ');
}

/** A pressure-filled pen stroke has no stroke paint; its width lives in the outline. */
export function isPressureStroke(object) {
  return object?.canvasKind === 'pen'
    && typeof object.fill === 'string' && object.fill !== ''
    && !object.stroke;
}

/**
 * Pen input (pointerType "pen") draws a variable-width filled outline from
 * PointerEvent.pressure. Mouse and touch keep the regular PencilBrush stroke.
 */
export class PressureBrush extends PencilBrush {
  constructor(canvas) {
    super(canvas);
    this.pressureEnabled = true;
    this._pressurePoints = null;
  }

  onMouseDown(pointer, options) {
    const event = options?.e;
    if (this.pressureEnabled && event?.pointerType === 'pen' && this.canvas._isMainEvent(event)) {
      this._pressurePoints = [[pointer.x, pointer.y, pressureOf(event)]];
      this._renderPressure(false);
      return;
    }
    this._pressurePoints = null;
    super.onMouseDown(pointer, options);
  }

  onMouseMove(pointer, options) {
    if (!this._pressurePoints) {
      super.onMouseMove(pointer, options);
      return;
    }
    const event = options?.e;
    if (!this.canvas._isMainEvent(event)) return;
    // Coalesced samples keep fast pen strokes smooth at high report rates.
    const samples = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : [];
    if (samples.length > 1) {
      for (const sample of samples) {
        const point = this.canvas.getScenePoint(sample);
        this._pushPressurePoint(point.x, point.y, pressureOf(sample));
      }
    } else {
      this._pushPressurePoint(pointer.x, pointer.y, pressureOf(event));
    }
    this._renderPressure(false);
  }

  onMouseUp(options) {
    if (!this._pressurePoints) return super.onMouseUp(options);
    if (!this.canvas._isMainEvent(options?.e)) return true;
    const points = this._pressurePoints;
    this._pressurePoints = null;
    const pathData = pressureStrokePath(points, this.width);
    this.canvas.clearContext(this.canvas.contextTop);
    if (!pathData) {
      this.canvas.requestRenderAll();
      return false;
    }
    const path = new Path(pathData, { fill: this.color, stroke: null, strokeWidth: 0 });
    this.canvas.fire('before:path:created', { path });
    this.canvas.add(path);
    this.canvas.requestRenderAll();
    path.setCoords();
    this.canvas.fire('path:created', { path });
    return false;
  }

  _pushPressurePoint(x, y, pressure) {
    const previous = this._pressurePoints[this._pressurePoints.length - 1];
    if (previous && previous[0] === x && previous[1] === y) {
      previous[2] = Math.max(previous[2], pressure);
      return;
    }
    this._pressurePoints.push([x, y, pressure]);
  }

  _renderPressure(last) {
    const context = this.canvas.contextTop;
    this.canvas.clearContext(context);
    const pathData = pressureStrokePath(this._pressurePoints, this.width, last);
    if (!pathData || typeof Path2D !== 'function') return;
    this._saveAndTransform(context);
    context.fillStyle = this.color;
    context.fill(new Path2D(pathData));
    context.restore();
  }
}
