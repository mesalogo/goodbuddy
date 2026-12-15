// Turns a hand-drawn stroke into a clean shape: line, rectangle, ellipse,
// triangle or other polygon with up to six corners. Pure geometry, no Fabric.

const MIN_SIZE = 12;
const MAX_POLYGON_CORNERS = 6;
// Turning angles smaller than this are a wobble along an edge, not a corner.
const STRAIGHT_TURN = (30 * Math.PI) / 180;
// Edges this close to horizontal/vertical make a quadrilateral an upright rectangle,
// and a line this close to an axis snaps onto it.
const AXIS_SNAP = (12 * Math.PI) / 180;
const LINE_AXIS_SNAP = (6 * Math.PI) / 180;

function distance(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function segmentDistance(point, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (!lengthSquared) return distance(point, a);
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

function pathLength(points) {
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    total += distance(points[index - 1], points[index]);
  }
  return total;
}

function bounds(points) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const { x, y } of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return { left: minX, top: minY, width: maxX - minX, height: maxY - minY };
}

function round(value) {
  return Math.round(value * 100) / 100;
}

function roundPoint(point) {
  return { x: round(point.x), y: round(point.y) };
}

// Ramer–Douglas–Peucker; keeps both end points.
function simplify(points, epsilon) {
  if (points.length < 3) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    let farthest = -1;
    let farthestDistance = 0;
    for (let index = first + 1; index < last; index += 1) {
      const value = segmentDistance(points[index], points[first], points[last]);
      if (value > farthestDistance) {
        farthestDistance = value;
        farthest = index;
      }
    }
    if (farthest >= 0 && farthestDistance > epsilon) {
      keep[farthest] = 1;
      stack.push([first, farthest], [farthest, last]);
    }
  }
  return points.filter((_, index) => keep[index]);
}

function turnAngle(previous, vertex, next) {
  const a = Math.atan2(vertex.y - previous.y, vertex.x - previous.x);
  const b = Math.atan2(next.y - vertex.y, next.x - vertex.x);
  let turn = Math.abs(b - a);
  if (turn > Math.PI) turn = 2 * Math.PI - turn;
  return turn;
}

// Corners of a closed stroke. The stroke usually starts mid-edge, so it is split
// at the point farthest from its start and both halves are simplified separately.
function closedCorners(points, epsilon) {
  let farthest = 0;
  let farthestDistance = 0;
  points.forEach((point, index) => {
    const value = distance(points[0], point);
    if (value > farthestDistance) {
      farthestDistance = value;
      farthest = index;
    }
  });
  const first = simplify(points.slice(0, farthest + 1), epsilon);
  const second = simplify([...points.slice(farthest), points[0]], epsilon);
  let corners = [...first, ...second.slice(1, -1)];
  let changed = true;
  while (changed && corners.length > 3) {
    changed = false;
    for (let index = 0; index < corners.length; index += 1) {
      const previous = corners[(index - 1 + corners.length) % corners.length];
      const next = corners[(index + 1) % corners.length];
      const vertex = corners[index];
      if (distance(previous, vertex) < epsilon
        || turnAngle(previous, vertex, next) < STRAIGHT_TURN) {
        corners = corners.filter((_, item) => item !== index);
        changed = true;
        break;
      }
    }
  }
  return corners;
}

function polygonError(points, corners) {
  let total = 0;
  for (const point of points) {
    let best = Infinity;
    for (let index = 0; index < corners.length; index += 1) {
      best = Math.min(best, segmentDistance(point, corners[index], corners[(index + 1) % corners.length]));
    }
    total += best;
  }
  return total / points.length;
}

function ellipseError(points, box) {
  const cx = box.left + box.width / 2;
  const cy = box.top + box.height / 2;
  const rx = box.width / 2;
  const ry = box.height / 2;
  let total = 0;
  for (const point of points) {
    const dx = point.x - cx;
    const dy = point.y - cy;
    const radius = Math.hypot(dx, dy);
    const normalized = Math.hypot(dx / rx, dy / ry);
    // Distance to the ellipse along the ray from its centre.
    total += normalized ? Math.abs(radius - radius / normalized) : Math.min(rx, ry);
  }
  return total / points.length;
}

function isUpright(corners) {
  return corners.every((corner, index) => {
    const next = corners[(index + 1) % corners.length];
    const angle = Math.abs(Math.atan2(next.y - corner.y, next.x - corner.x)) % (Math.PI / 2);
    return Math.min(angle, Math.PI / 2 - angle) <= AXIS_SNAP;
  });
}

function snapLineEnd(start, end) {
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const step = Math.PI / 2;
  const snapped = Math.round(angle / step) * step;
  if (Math.abs(angle - snapped) > LINE_AXIS_SNAP) return end;
  const length = distance(start, end);
  return { x: start.x + Math.cos(snapped) * length, y: start.y + Math.sin(snapped) * length };
}

function withoutDuplicates(points) {
  const result = [];
  for (const point of points) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    if (!result.length || distance(result[result.length - 1], point) >= 1) result.push(point);
  }
  return result;
}

/**
 * Recognise the stroke described by `input` (scene points in drawing order).
 * Returns null when it does not look like a supported shape, otherwise one of
 * `{ kind: 'line', start, end }`, `{ kind: 'rectangle' | 'ellipse', left, top, width, height }`
 * or `{ kind: 'polygon', points }`.
 */
export function recognizeShape(input) {
  const points = withoutDuplicates(Array.isArray(input) ? input : []);
  if (points.length < 4) return null;
  const box = bounds(points);
  const size = Math.max(box.width, box.height);
  if (size < MIN_SIZE) return null;
  const length = pathLength(points);
  const start = points[0];
  const end = points[points.length - 1];
  const chord = distance(start, end);

  if (chord >= 0.9 * length) {
    const deviation = Math.max(...points.map(point => segmentDistance(point, start, end)));
    if (deviation > Math.max(3, 0.06 * chord)) return null;
    return { kind: 'line', start: roundPoint(start), end: roundPoint(snapLineEnd(start, end)) };
  }

  // Everything else must close back on itself and have some area.
  if (chord > Math.max(16, 0.2 * size)) return null;
  const minSide = Math.min(box.width, box.height);
  if (minSide < Math.max(MIN_SIZE / 2, 0.12 * size)) return null;

  const tolerance = Math.max(2.5, 0.06 * Math.sqrt(box.width * box.height));
  const corners = closedCorners(points, Math.max(3, 0.03 * length));
  const polygonFits = corners.length >= 3 && corners.length <= MAX_POLYGON_CORNERS;
  const polygonDeviation = polygonFits ? polygonError(points, corners) : Infinity;
  const ellipseDeviation = ellipseError(points, box);

  if (polygonDeviation <= ellipseDeviation && polygonDeviation <= tolerance) {
    if (corners.length === 4 && isUpright(corners)) {
      const rectangle = bounds(corners);
      return {
        kind: 'rectangle',
        left: round(rectangle.left),
        top: round(rectangle.top),
        width: round(rectangle.width),
        height: round(rectangle.height)
      };
    }
    return { kind: 'polygon', points: corners.map(roundPoint) };
  }
  if (ellipseDeviation <= tolerance) {
    return {
      kind: 'ellipse',
      left: round(box.left),
      top: round(box.top),
      width: round(box.width),
      height: round(box.height)
    };
  }
  return null;
}
