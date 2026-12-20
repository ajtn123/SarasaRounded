import { fromSegments, toSegments } from "./contours.mjs";
import {
  cross,
  dot,
  lerp,
  norm,
  samePoint,
  segmentPoint,
  segmentTangent,
  sub,
  trim,
} from "./geometry.mjs";
import { settings } from "./settings.mjs";

const move = (p, v, k) => ({ x: p.x + k * v.x, y: p.y + k * v.y });

// Measure from either end in font units. Bézier parameters are not distances.
function measure(s) {
  if (!s.c1) return { length: norm(sub(s.end, s.start)), area: cross(s.start, s.end) };
  const distances = [0];
  let length = 0,
    area = 0,
    prev = s.start;
  for (let i = 1; i <= 24; i++) {
    const p = segmentPoint(s, i / 24);
    length += norm(sub(p, prev));
    area += cross(prev, p);
    distances.push(length);
    prev = p;
  }
  return { length, area, distances };
}

function parameter({ length, distances }, d) {
  if (d <= 0) return 0;
  if (d >= length) return 1;
  if (!distances) return d / length;
  let i = 1;
  while (distances[i] < d) i++;
  return (
    (i - 1 + (d - distances[i - 1]) / (distances[i] - distances[i - 1])) / (distances.length - 1)
  );
}

function unit(v) {
  const n = norm(v);
  return { x: v.x / n, y: v.y / n };
}

// Tangent circular-arc approximation. Cap handles on tight bends to avoid loops.
function join(prev, next) {
  const start = prev.end,
    end = next.start;
  const u = unit(prev.tangent ?? segmentTangent(prev, 1)),
    v = unit(next.tangent ?? segmentTangent(next, 0));
  const chord = sub(end, start);
  if (!(dot(u, chord) > 0 && dot(v, chord) > 0)) return { start, end };
  const angle = Math.atan2(Math.abs(cross(u, v)), dot(u, v));
  const k = norm(chord) / (3 * Math.cos(angle / 4) ** 2);
  return { start, c1: move(start, u, k), c2: move(end, v, -k), end };
}

// Flatten only paired feet below a shared baseline. A lone stroke end is ambiguous.
function flattenFeet(edges, scale) {
  const n = edges.length;
  if (n < 8) return edges;
  for (let i = 0; i < n; i++) {
    const run = Array.from({ length: 7 }, (_, k) => edges[(i + k) % n]);
    if (run.some(s => s.c1)) continue;
    const [left, a, up, base, down, b, right] = run.map(s => sub(s.end, s.start));
    if (left.x || up.x || down.x || right.x || a.y || base.y || b.y) continue;
    if (
      a.x < 35 * scale ||
      b.x < 35 * scale ||
      Math.max(a.x, b.x) > 115 * scale ||
      Math.abs(a.x - b.x) > 24
    )
      continue;
    if (base.x < Math.max(a.x, b.x) || up.y <= 0 || down.y >= 0) continue;
    if (Math.max(up.y, -down.y) > 100 || Math.abs(up.y + down.y) > 35) continue;
    if (-left.y - up.y < 2 * a.x || right.y + down.y < 2 * b.x) continue;
    const p = { x: run[0].start.x, y: run[3].start.y };
    const q = { x: run[6].end.x, y: p.y };
    const rest = edges.slice(i).concat(edges.slice(0, i)).slice(7);
    return flattenFeet(
      [
        { start: run[0].start, end: p },
        { start: p, end: q },
        { start: q, end: run[6].end },
        ...rest,
      ],
      scale,
    );
  }
  return edges;
}

// A slanted end face may not be perpendicular to its stroke. Project both
// corners onto the stroke axis so the two sides meet a common semicircle.
function slantedCap(edges, metrics, i, scale) {
  const s = edges[i],
    j = (i + 1) % edges.length;
  const width = metrics[i].length;
  if (width < 35 * scale || width > 115 * scale || s.start.x === s.end.x || s.start.y === s.end.y)
    return;
  const u = unit(segmentTangent(edges.at(i - 1), 1)),
    v = unit(segmentTangent(edges[j], 0));
  if (!(dot(u, v) < -0.88)) return;
  const axis = unit(sub(u, v)),
    tangent = { x: -axis.y, y: axis.x };
  const face = sub(s.end, s.start);
  // Slightly curved end faces occur on both lower strokes of 人.
  if (width > 1.05 * norm(face)) return;
  const radius = dot(face, tangent) / 2,
    skew = dot(face, axis) / 2;
  if (radius < 0.4 * width) return;
  const before = radius - skew,
    after = radius + skew;
  if (metrics.at(i - 1).length < 2 * before || metrics[j].length < 2 * after) return;
  return { before, after, tangent };
}

// Smooth joins may be crossed, but never let two cuts overlap. The smaller
// request gets its full share first, with equal shares for two large cuts.
function allocate(edges, metrics, corners) {
  const n = edges.length;
  for (const [i, start] of corners.entries()) {
    if (!start.stop) continue;
    let j = i,
      length = 0;
    do {
      length += metrics[j].length;
      j = (j + 1) % n;
    } while (!corners[j].stop);
    const end = corners[j];
    // A nearly reversed edge retraces the previous stroke. Consuming the
    // whole stub can expose an overlap that integer rounding used to hide.
    if (Math.max(Math.abs(start.angle), Math.abs(end.angle)) > 0.94 * Math.PI) {
      start.after = end.before = length / 2;
      continue;
    }
    // The offset solver can need slightly more length than the straight-line
    // estimate. Partition spare length too, so it cannot be spent twice.
    const spare = length - start.want - end.want;
    if (spare > 0) {
      start.after = !start.want ? 0 : end.want ? start.want + spare / 2 : length;
    } else {
      start.after = Math.min(start.want, Math.max(length / 2, length - end.want));
    }
    end.before = length - start.after;
  }
}

const turn = (u, v) => Math.atan2(cross(u, v), dot(u, v));

// Parameterize each side away from the corner. Do not borrow length around
// inflections or a run of small turns that together form a significant bend.
function sample(edges, metrics, index, step, distance) {
  const n = edges.length;
  let i = step < 0 ? (index + n - 1) % n : index;
  let previous,
    total = 0,
    positive = 0,
    negative = 0;
  for (let crossed = 0; crossed < n; crossed++) {
    const edge = edges[i],
      m = metrics[i];
    const length = Math.min(distance, m.length);
    const t = parameter(m, step < 0 ? m.length - length : length);
    const start = step < 0 ? 1 : 0;
    const steps = edge.c1 ? 4 : 1;
    for (let k = 0; k <= steps; k++) {
      const tangent = segmentTangent(edge, start + ((t - start) * k) / steps);
      if (previous) {
        const angle = turn(previous, tangent);
        total += Math.abs(angle);
        // A small mismatch between two endpoint tangents contributes to the
        // turn budget but is not a reversal of curvature within the stroke.
        if (k) {
          positive += Math.max(angle, 0);
          negative += Math.max(-angle, 0);
        }
      }
      previous = tangent;
    }
    if (total > Math.PI / 9 || Math.min(positive, negative) > Math.PI / 36) return;
    if (distance <= m.length + 1e-8) {
      const tangent = segmentTangent(edge, t);
      if (!norm(tangent)) return;
      return { point: segmentPoint(edge, t), u: unit(tangent), crossed };
    }
    distance -= m.length;
    i = (i + step + n) % n;
  }
}

// Intersect the two offset curves. Linearize along their tangents and
// re-evaluate the normals after every step. Distances are in design units.
function fit(edges, metrics, i, corner, radius) {
  const signed = Math.sign(corner.angle) * radius;
  let a = radius * corner.tan,
    b = a;
  function center({ point, u }) {
    return { x: point.x - u.y * signed, y: point.y + u.x * signed };
  }
  for (let k = 0; k < 7; k++) {
    if (!(a >= 1 && b >= 1 && a <= corner.before + 1e-8 && b <= corner.after + 1e-8)) return;
    const left = sample(edges, metrics, i, -1, a),
      right = sample(edges, metrics, i, 1, b);
    if (!left || !right) return;
    const det = cross(left.u, right.u);
    if (det * Math.sign(signed) < 0.15) return;
    const delta = sub(center(left), center(right));
    if (norm(delta) < 0.03) return { a, b, radius, crossed: left.crossed + right.crossed };
    a += cross(delta, right.u) / det;
    b += cross(left.u, delta) / det;
  }
}

function plan(edges, metrics, i, c) {
  const limit = Math.min(c.want, c.before, c.after);
  const basic = { a: c.old, b: c.old, crossed: 0 };
  if (limit <= c.old + 1e-6 || limit < 1) return basic;
  const prev = edges.at(i - 1),
    next = edges[i];
  if (!prev.c1 && !next.c1 && limit <= Math.min(metrics.at(i - 1).length, metrics[i].length)) {
    return { a: limit, b: limit, crossed: 0 };
  }
  let low = c.old,
    high = limit,
    best = basic;
  for (let k = 0; k < 7 && high - low > 0.01; k++) {
    const cut = k === 0 ? high : (low + high) / 2;
    const solution = fit(edges, metrics, i, c, cut / c.tan);
    if (solution) {
      best = solution;
      low = cut;
    } else high = cut;
  }
  return best;
}

function consume(cuts, metrics, i, step, distance) {
  for (let k = 0; k < metrics.length && distance > 1e-8; k++) {
    const used = Math.min(distance, metrics[i].length);
    cuts[i] = distance;
    distance -= used;
    i = (i + step + metrics.length) % metrics.length;
  }
}

/**
 * Fit tangent arcs to one closed CFF contour. Distances are in font units.
 * @param {Array<{x:number,y:number,kind:number}>} points
 * @param {number} [outer] Convex corner radius.
 * @param {number} [inner] Concave corner radius.
 * @param {boolean} [slanted] Enable angled stroke caps.
 * @param {boolean} [removeFeet] Flatten paired baseline projections.
 * @param {Function} [protect] Return true for points that must stay unchanged.
 * @param {number} [scale] Stroke weight relative to Regular.
 * @param {Function} [report] Optional per-corner audit callback.
 */
export function roundContour(
  points,
  outer = settings.weights.Regular.outer,
  inner = settings.weights.Regular.inner,
  slanted = settings.roundSlantedCaps,
  removeFeet = settings.removeFeet,
  protect,
  scale = 1,
  report,
) {
  const segments = toSegments(points).filter(s => s.c1 || !samePoint(s.start, s.end));
  const edges = removeFeet ? flattenFeet(segments, scale) : segments;
  const n = edges.length;
  if (n < 2) return points;
  const metrics = edges.map(measure);
  const area = metrics.reduce((sum, m) => sum + m.area, 0);
  // CFF ink is on the left in both windings. A left turn is a convex
  // ink corner even when the stroke projects into a clockwise counter.
  const corners = edges.map((edge, i) => {
    const angle = turn(segmentTangent(edges.at(i - 1), 1), segmentTangent(edge, 0));
    const guarded = Boolean(protect?.(edge.start));
    const abs = Math.abs(angle);
    const eligible =
      !guarded &&
      abs >= Math.PI / 12 &&
      abs <= 0.94 * Math.PI &&
      !(angle < 0 && area > 0 && abs > 0.75 * Math.PI);
    const radius = angle > 0 ? outer : inner;
    const tan = Math.tan(abs / 2);
    const want = eligible ? radius * Math.min(tan, 1.25) : 0;
    const old = Math.min(want, metrics.at(i - 1).length / 2, metrics[i].length / 2);
    return {
      angle,
      radius,
      tan,
      want,
      old: old >= 1 ? old : 0,
      stop: guarded || abs >= Math.PI / 18,
      guarded,
    };
  });
  if (!corners.some(c => c.want)) return points;
  const caps = new Map();
  if (slanted && area > 0) {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (corners[i].guarded || corners[j].guarded || caps.has((i + n - 1) % n) || caps.has(j))
        continue;
      const cap = slantedCap(edges, metrics, i, scale);
      if (!cap) continue;
      corners[i].want = cap.before;
      corners[j].want = cap.after;
      corners[i].stop = corners[j].stop = true;
      caps.set(i, cap);
    }
  }
  allocate(edges, metrics, corners);
  const starts = Array(n).fill(0),
    ends = Array(n).fill(0);
  for (const [i, c] of corners.entries()) {
    const prev = (i + n - 1) % n;
    if (caps.has(i)) {
      ends[prev] = caps.get(i).before;
      continue;
    }
    if (caps.has(prev)) {
      starts[i] = caps.get(prev).after;
      continue;
    }
    if (!c.want) continue;
    const { a, b, radius, crossed } = plan(edges, metrics, i, c);
    consume(ends, metrics, prev, -1, a);
    consume(starts, metrics, i, 1, b);
    if (report) {
      const actual = radius ?? (a + b) / (2 * c.tan);
      report({
        point: edges[i].start,
        radius: c.radius,
        previous: c.old / c.tan,
        actual,
        reason:
          actual >= c.radius - 0.05
            ? "full"
            : Math.min(c.before, c.after) < c.want
              ? "space"
              : "geometry",
        segments: crossed,
      });
    }
  }
  const pieces = edges
    .map((s, i) => {
      if (caps.has(i)) {
        const p = lerp(s.start, s.end, 0.5);
        return { start: p, end: p, tangent: caps.get(i).tangent };
      }
      const m = metrics[i];
      if (starts[i] > m.length + 1e-8 || ends[i] > m.length + 1e-8) return null;
      const a = parameter(m, starts[i]),
        b = parameter(m, m.length - ends[i]);
      if (b - a < 1e-9) {
        // Two quarter arcs meet at a stroke tip. Keep the original tangent.
        const p = segmentPoint(s, a);
        return { start: p, end: p, tangent: segmentTangent(s, a) };
      }
      return trim(s, a, b);
    })
    .filter(Boolean);
  const result = [];
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i],
      next = pieces[(i + 1) % pieces.length];
    if (!piece.tangent) result.push(piece);
    if (!samePoint(piece.end, next.start)) result.push(join(piece, next));
  }
  return result.length ? fromSegments(result) : points;
}
