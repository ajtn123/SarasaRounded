import { fromSegments, toSegments } from "./contours.mjs";
import { crossings } from "./crossings.mjs";
import { cross, dot, norm, samePoint, sub } from "./geometry.mjs";
import { quantizeContour } from "./resolve-crossings.mjs";

const line = (start, end) => ({ start, end });
const vector = s => sub(s.end, s.start);
const length = s => norm(vector(s));
const horizontal = s => !s.c1 && s.start.y === s.end.y;
const vertical = s => !s.c1 && s.start.x === s.end.x;

// A dot has two nearly parallel sides and two short, diagonal end faces.
// Test the reconstructed stroke before cutting any connections to the counter.
function isDot(edges, stem) {
  const [a, b, c, d] = edges;
  if (a.c1 || c.c1 || (!b.c1 && !d.c1)) return false;
  if (edges.some(e => e.start.x === e.end.x || e.start.y === e.end.y)) return false;
  if (edges.some(e => length(e) > 300)) return false;
  for (const face of [a, c]) {
    if (length(face) < stem * 0.22 || length(face) > stem * 1.35) return false;
  }
  for (const [s, t] of [
    [a, c],
    [b, d],
  ]) {
    if (dot(vector(s), vector(t)) > -0.84 * length(s) * length(t)) return false;
  }
  return edges.every((s, i) => {
    const t = edges[(i + 1) % 4];
    return cross(vector(s), vector(t)) > 0.48 * length(s) * length(t);
  });
}

function close(edges) {
  return fromSegments(edges.map(s => (s.implicit ? line(s.start, s.end) : s)));
}

function reconnect(run) {
  if (run[0].c1 || run[2].c1) run.push(run.shift());
  if (run[0].c1 || run[2].c1) return;
  return run.map((s, j) => (j % 2 ? s : line(run.at(j - 1).end, run[(j + 1) % 4].start)));
}

// A narrow bridge interrupts a single straight wall of a clockwise counter.
function detach(edges, stem) {
  const n = edges.length;
  for (let i = 0; i < n; i++) {
    const left = edges[i],
      right = edges[(i + 5) % n];
    if (!((horizontal(left) && horizontal(right)) || (vertical(left) && vertical(right)))) continue;
    const gap = sub(right.start, left.end);
    if (
      cross(vector(left), gap) ||
      dot(vector(left), gap) < 0 ||
      dot(vector(left), vector(right)) <= 0
    )
      continue;
    if (norm(gap) > 0.55 * stem) continue;
    const run = Array.from({ length: 4 }, (_, j) => edges[(i + 1 + j) % n]);
    const stroke = reconnect(run);
    if (!stroke || !isDot(stroke, stem)) continue;
    const rest = edges.slice(i).concat(edges.slice(0, i)).slice(6);
    return [[line(left.start, right.end), ...rest], stroke];
  }
}

// In heavier weights the same dot can span two opposite horizontal walls.
// The cut may precede or follow the curve, depending on the slope.
function half(edges) {
  if (edges.length !== 5) return;
  for (let i = 0; i < 5; i++) {
    const [a, first, second, b, wall] = edges.slice(i).concat(edges.slice(0, i));
    if (!horizontal(a) || !horizontal(b) || Boolean(first.c1) === Boolean(second.c1)) continue;
    if (first.start.x === first.end.x || first.start.y === first.end.y) continue;
    return { a, first, second, b, wall };
  }
}

function combine(p, q, stem) {
  if (Boolean(p.first.c1) !== Boolean(q.first.c1)) return;
  if (p.a.end.y !== q.b.start.y || p.b.start.y !== q.a.end.y) return;
  for (const [u, v] of [
    [p, q],
    [q, p],
  ]) {
    const gap = (v.b.start.x - u.a.end.x) * Math.sign(vector(u.a).x);
    if (gap < 0 || gap > 0.72 * stem || gap > 2 * length(u.first.c1 ? u.second : u.first)) return;
    if (Math.abs(vector(u.wall).x) > Math.abs(vector(u.wall).y) * 0.45) return;
    if (Math.abs(vector(u.wall).y) < stem * 0.65) return;
  }
  const run = [p.first, p.second, q.first, q.second];
  if (run[0].c1) run.push(run.shift());
  if (!isDot(run, stem)) return;
  const stroke = reconnect(run);
  return [[line(p.a.start, q.b.end), q.wall, line(q.a.start, p.b.end), p.wall], stroke];
}

// A diagonal can also pinch off a triangular corner of a rectangular counter.
// Require two aligned walls and a shared endpoint before joining the halves.
function cornerPair(triangle, rest, stem) {
  if (triangle.length !== 3 || rest.length !== 7) return;
  const i = triangle.findIndex(s => s.c1);
  if (i < 0) return;
  const curve = triangle[i],
    a = triangle[(i + 1) % 3],
    b = triangle[(i + 2) % 3];
  if (!((horizontal(a) && vertical(b)) || (vertical(a) && horizontal(b)))) return;
  for (let j = 0; j < 7; j++) {
    const [u, v, w, z, cap, other, end] = rest.slice(j).concat(rest.slice(0, j));
    if (!other.c1 || cap.c1 || end.c1 || u.c1 || z.c1) continue;
    if (!samePoint(b.end, u.start) && !samePoint(a.start, z.end)) continue;
    const d1 = sub(u.start, b.end),
      d2 = sub(a.start, z.end);
    if (norm(d1) + norm(d2) > stem * 0.4) continue;
    if (
      cross(vector(b), d1) ||
      cross(vector(a), d2) ||
      cross(vector(b), vector(u)) ||
      cross(vector(a), vector(z))
    )
      continue;
    if (dot(vector(b), vector(u)) <= 0 || dot(vector(a), vector(z)) <= 0) continue;
    const stroke = reconnect([cap, other, end, curve]);
    if (!isDot(stroke, stem)) continue;
    return [[line(b.start, u.end), v, w, line(z.start, a.end)], stroke];
  }
}

function separateDots(contours, stem, dots) {
  const pending = [];
  let result;
  for (const [i, c] of contours.entries()) {
    if (c.length < 5) continue;
    let edges = toSegments(c).filter(s => s.c1 || !samePoint(s.start, s.end));
    if (edges.reduce((a, s) => a + cross(s.start, s.end), 0) >= 0) continue;
    while (edges.length >= 8) {
      const pair = detach(edges, stem);
      if (!pair) break;
      result ??= contours.slice();
      edges = pair[0];
      result[i] = close(edges);
      dots.push(result.length);
      result.push(close(pair[1]));
    }
    const part = half(edges);
    if (!part && edges.length !== 3 && edges.length !== 7) continue;
    let matched = false;
    for (const [j, h] of pending.entries()) {
      if (Boolean(part) !== Boolean(h.part)) continue;
      const pair = part
        ? combine(h.part, part, stem)
        : edges.length === 3
          ? cornerPair(edges, h.edges, stem)
          : cornerPair(h.edges, edges, stem);
      if (!pair) continue;
      result ??= contours.slice();
      result[h.i] = close(pair[0]);
      result[i] = close(pair[1]);
      dots.push(i);
      pending.splice(j, 1);
      matched = true;
      break;
    }
    if (!matched) pending.push({ i, edges, part });
  }
  return result ?? contours;
}

function inset(c, scale) {
  const corners = c.filter(p => !p.kind);
  const center = key =>
    (Math.min(...corners.map(p => p[key])) + Math.max(...corners.map(p => p[key]))) / 2;
  const x = center("x"),
    y = center("y");
  return c.map(p => ({ kind: p.kind, x: x + (p.x - x) * scale, y: y + (p.y - y) * scale }));
}

/**
 * Separate touching dots, testing progressively smaller insets against the
 * surrounding strokes. Return undefined when no safe split was found.
 */
export function roundSeparatedDots(contours, stem, round) {
  const dots = [];
  const parts = separateDots(contours, stem, dots);
  if (!dots.length) return;
  const rounded = parts.map(round);
  for (const scale of [1, 0.94, 0.88]) {
    const candidate = rounded.slice();
    if (scale !== 1) for (const i of dots) candidate[i] = quantizeContour(inset(rounded[i], scale));
    if (crossings(candidate, 256)) continue;
    const integer = candidate.map(c =>
      c.map(p => ({ kind: p.kind, x: Math.round(p.x), y: Math.round(p.y) })),
    );
    // Other contours can already require fractional coordinates. The compact
    // exporter keeps those at full precision. Test the new dots separately.
    const existing = integer.filter((_, i) => !dots.includes(i));
    if (crossings(integer, 256) === crossings(existing, 256)) return candidate;
  }
}
