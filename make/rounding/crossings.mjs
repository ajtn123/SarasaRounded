import { toSegments } from "./contours.mjs";
import { segmentPoint, split } from "./geometry.mjs";

function side(a, b, p) {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
}

// Approximate cubic arcs by chords. Exclude tangencies and shared endpoints.
export function crossings(contours, steps = 8) {
  if (steps === 256) return fineCrossings(contours);
  const lines = [];
  for (const c of contours) {
    for (const s of toSegments(c)) {
      const n = s.c1 ? steps : 1;
      let a = s.start;
      for (let i = 1; i <= n; i++) {
        const b = i === n ? s.end : segmentPoint(s, i / n);
        lines.push({
          a,
          b,
          left: Math.min(a.x, b.x),
          right: Math.max(a.x, b.x),
          bottom: Math.min(a.y, b.y),
          top: Math.max(a.y, b.y),
        });
        a = b;
      }
    }
  }
  lines.sort((a, b) => a.left - b.left);
  let count = 0;
  for (let i = 0; i < lines.length; i++) {
    const p = lines[i];
    for (let j = i + 1; j < lines.length && lines[j].left <= p.right; j++) {
      const q = lines[j];
      if (q.bottom > p.top || q.top < p.bottom) continue;
      if (
        side(p.a, p.b, q.a) * side(p.a, p.b, q.b) < 0 &&
        side(q.a, q.b, p.a) * side(q.a, q.b, p.b) < 0
      )
        count++;
    }
  }
  return count;
}

// Subdivide only overlapping control boxes. Eight bisections give the same
// 256 chords per cubic without materializing them for the whole glyph.
function bounds(segment, depth) {
  const { start, c1, c2, end } = segment;
  const curved = depth && c1;
  return {
    segment,
    depth: curved ? depth : 0,
    left: curved ? Math.min(start.x, c1.x, c2.x, end.x) : Math.min(start.x, end.x),
    right: curved ? Math.max(start.x, c1.x, c2.x, end.x) : Math.max(start.x, end.x),
    bottom: curved ? Math.min(start.y, c1.y, c2.y, end.y) : Math.min(start.y, end.y),
    top: curved ? Math.max(start.y, c1.y, c2.y, end.y) : Math.max(start.y, end.y),
    halves: null,
  };
}

function halves(box) {
  if (!box.halves) {
    const [a, b] = split(box.segment, 0.5);
    box.halves = [bounds(a, box.depth - 1), bounds(b, box.depth - 1)];
  }
  return box.halves;
}

function between(p, q) {
  if (p.right <= q.left || q.right <= p.left || p.top <= q.bottom || q.top <= p.bottom) return 0;
  if (!p.depth && !q.depth) {
    const { start: a, end: b } = p.segment;
    const { start: c, end: d } = q.segment;
    return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0 ? 1 : 0;
  }
  if (q.depth > p.depth) return between(q, p);
  const [a, b] = halves(p);
  return between(a, q) + between(b, q);
}

function monotone(a, b, c, d) {
  return (a <= b && b <= c && c <= d) || (a >= b && b >= c && c >= d);
}

function within(box) {
  if (box.depth < 2) return 0;
  const { start: a, c1: b, c2: c, end: d } = box.segment;
  if (monotone(a.x, b.x, c.x, d.x) || monotone(a.y, b.y, c.y, d.y)) return 0;
  const [left, right] = halves(box);
  return within(left) + within(right) + between(left, right);
}

function fineCrossings(contours) {
  const boxes = [];
  for (const c of contours) for (const s of toSegments(c)) boxes.push(bounds(s, 8));
  boxes.sort((a, b) => a.left - b.left);
  let count = 0;
  for (const [i, p] of boxes.entries()) {
    count += within(p);
    for (let j = i + 1; j < boxes.length && boxes[j].left < p.right; j++)
      count += between(p, boxes[j]);
  }
  return count;
}
