import { fromSegments, toSegments } from "./contours.mjs";
import { cross, segmentPoint, segmentTangent, trim } from "./geometry.mjs";

// Stable indices shared with the per-category audit tables.
const LEFT = 0,
  RIGHT = 1,
  SHARED = 2,
  DIVIDED = 3,
  ANGLED = 4;
const OPEN = 5,
  UNMATCHED = 6,
  LONG = 7;

const dx = s => s.end.x - s.start.x,
  dy = s => s.end.y - s.start.y;
const horizontal = s => Math.abs(dy(s)) <= 0.12 * Math.abs(dx(s));
const shallow = s => Math.abs(dy(s)) <= 0.25 * Math.abs(dx(s));
const vertical = s => Math.abs(dx(s)) <= 0.22 * Math.abs(dy(s));
const near = (a, b, t) => Math.abs(a - b) <= t;

function pathsOf(contours) {
  return contours.map(c => toSegments(c).filter(s => s.c1 || dx(s) || dy(s)));
}

/** Collect baseline projections for audit reports, using the current stroke width. */
export function findFeet(contours, stem) {
  return detect(pathsOf(contours), stem);
}

// A short upturn at the end of a stroke is only a candidate. Look for
// the opposite edge of the same horizontal stroke, even in an open frame.
function detect(paths, stem) {
  const areas = paths.map(e => e.reduce((a, s) => a + cross(s.start, s.end), 0));
  const rims = paths.flatMap((e, ci) =>
    e.filter(s => shallow(s) && dx(s) < -stem * 0.25).map(s => ({ s, ci })),
  );
  const feet = [];
  for (const [ci, e] of paths.entries()) {
    if (e.length < 5 || areas[ci] <= 0) continue;
    const at = i => e[(i + e.length) % e.length];
    for (const [i, tip] of e.entries()) {
      const w = dx(tip);
      if (!horizontal(tip) || w < 0.32 * stem || w > 1.65 * stem) continue;
      const down = at(i - 1),
        up = at(i + 1);
      if (!vertical(down) || !vertical(up) || dy(down) >= 0 || dy(up) <= 0) continue;
      const left = dy(up) < -dy(down);
      const outer = left ? down : up,
        stub = left ? up : down,
        base = at(i + (left ? 2 : -2));
      const depth = Math.abs(dy(stub)),
        rise = Math.abs(dy(outer)) - depth;
      if (!shallow(base) || dx(base) < 0.25 * w || rise < 0.6 * w) continue;
      const anchor = left ? base.start : base.end;
      const matching = rims.filter(({ s: r, ci: rim }) => {
        // A rising bottom stroke in a narrow open radical can exceed the
        // horizontal tolerance. Require parallel sides and an opposite wall.
        if (!horizontal(base) || !horizontal(r)) {
          const wall = at(i + (left ? 3 : -3));
          if (rim !== ci || !vertical(wall) || (left ? dy(wall) <= 0 : dy(wall) >= 0)) return false;
          if (Math.abs(dy(base) / dx(base) - dy(r) / dx(r)) > 0.08) return false;
        }
        const p = left ? r.end : r.start;
        return (
          near(p.x, anchor.x, 0.28 * w) &&
          p.y - anchor.y > 0.28 * stem &&
          p.y - anchor.y < 1.55 * stem
        );
      });
      if (!horizontal(base) && !matching.length) continue;
      const closed = matching.some(m => areas[m.ci] < 0);
      // Tall counters can have a substantial foot even in a very light face.
      // A short counter above a long downward stroke is usually a leg or hook.
      const wall = at(i + (left ? 3 : -3));
      const returns = vertical(wall) && (left ? dy(wall) : -dy(wall)) >= 0.4 * rise;
      const extension = matching.length > 0 && depth <= Math.min(rise / 3, 5 * w);
      // Retain the historical audit range for unrelated protrusions.
      if (depth > 140 && !extension && (!matching.length || closed)) continue;
      // Repeated arms along the same side of a spine are not frame bottoms.
      const arms =
        closed || !matching.length
          ? 0
          : e.filter(
              s =>
                horizontal(s) &&
                dx(s) > w * 0.7 &&
                s.start.y >= anchor.y &&
                near((left ? s.start : s.end).x, anchor.x, 0.22 * w),
            ).length;
      const angled = [down, tip, up, base].some(s => s.c1 || dx(s) * dy(s));
      const x = (tip.start.x + tip.end.x) / 2,
        y = (tip.start.y + tip.end.y) / 2;
      feet.push({
        ci,
        i,
        n: e.length,
        left,
        x,
        y,
        w,
        depth,
        rise,
        baseY: anchor.y,
        span: dx(base),
        frame: matching.length > 0,
        closed,
        extension,
        returns,
        spine: false,
        arms,
        angled,
      });
    }
  }
  // A single comb can be an open frame. Only protect opposed spines
  // whose horizontal arms point outwards at approximately the same height.
  const combs = feet.filter(f => f.arms >= 3);
  for (const a of combs) {
    if (a.left) continue;
    for (const b of combs) {
      if (!b.left || b.x <= a.x || b.x - a.x > 7 * stem) continue;
      if (!near(a.baseY, b.baseY, stem) || !near(a.y, b.y, stem)) continue;
      a.spine = b.spine = true;
    }
  }
  return feet.filter(f => f.depth <= 140 || f.extension);
}

/**
 * Pair projections sharing a baseline and classify standalone legs.
 * @param {ReturnType<typeof findFeet>} feet
 * @param {boolean} [adaptive] Allow long legs with strong frame evidence.
 */
export function classifyFeet(feet, adaptive = false) {
  const pending = new Set(feet);
  const groups = [];
  for (const f of feet) {
    if (!pending.has(f) || !f.left) continue;
    const right = feet
      .filter(
        q =>
          pending.has(q) &&
          !q.left &&
          q.ci === f.ci &&
          q.x > f.x &&
          Math.abs(q.baseY - f.baseY) <= 2,
      )
      .sort((a, b) => a.x - b.x)[0];
    if (!right) continue;
    const direct = (right.i - f.i + f.n) % f.n === 4;
    if (!direct && !(f.closed && right.closed)) continue;
    pending.delete(f);
    pending.delete(right);
    groups.push([direct ? SHARED : DIVIDED, [f, right]]);
  }
  for (const f of pending) groups.push([f.left ? LEFT : RIGHT, [f]]);
  return groups.map(([type, list]) => {
    // Preserve the original length buckets for comparable audit reports.
    const long = list.some(f => f.depth > 100);
    // An isolated long leg needs a wall at the far end of the base.
    // At a junction a tall closed counter can meet a diagonal instead.
    const supported = list.every(
      f =>
        f.extension &&
        (type === SHARED || f.returns || (f.closed && !f.angled && f.rise >= 4 * f.depth)) &&
        (f.closed || f.arms < 2),
    );
    if (long && !(adaptive && supported)) type = LONG;
    else if (!list.every(f => f.closed)) type = list.every(f => f.frame) ? OPEN : UNMATCHED;
    else if (list.some(f => f.angled)) type = ANGLED;
    return [type, list];
  });
}

// Intersect the outside wall with the extended lower edge of the frame.
// Subdivide a curved wall instead of replacing the whole stroke with a line.
function flatten(edges, f) {
  const at = offset => (f.i + offset + f.n) % f.n;
  const dir = f.left ? 1 : -1;
  const outer = edges[at(-dir)],
    base = edges[at(2 * dir)];
  if (!outer || !base || !edges[at(dir)] || !edges[f.i]) return false;
  const anchor = f.left ? base.start : base.end;
  const tangent = segmentTangent(base, f.left ? 0 : 1);
  if (tangent.x <= 0 || Math.abs(tangent.y) > 0.25 * tangent.x) return false;
  const slope = tangent.y / tangent.x;
  const distance = p => p.y - anchor.y - slope * (p.x - anchor.x);
  const a = distance(outer.start),
    b = distance(outer.end);
  if (a * b >= 0) return false;
  let t = a / (a - b);
  if (outer.c1) {
    let lo = 0,
      hi = 1;
    for (let n = 0; n < 32; n++) {
      t = (lo + hi) / 2;
      if (distance(segmentPoint(outer, t)) * a > 0) lo = t;
      else hi = t;
    }
  }
  const wall = f.left ? trim(outer, 0, t) : trim(outer, t, 1);
  const p = f.left ? wall.end : wall.start;
  if (!slope) p.y = anchor.y;
  edges[at(-dir)] = wall;
  edges[f.i] = null;
  if (base.c1) {
    // Continue the tangent to the wall without moving either control point.
    edges[at(dir)] = f.left ? { start: p, end: anchor } : { start: anchor, end: p };
  } else {
    edges[at(dir)] = null;
    edges[at(2 * dir)] = f.left ? { start: p, end: base.end } : { start: base.start, end: p };
  }
  return true;
}

/**
 * Trim confirmed frame feet, keeping segment indices stable until both
 * ends of a shared edge are trimmed. Preserve ambiguous spines and open legs.
 * @param {Array<Array<{x:number,y:number,kind:number}>>} contours
 * @param {number} stem Reference stroke width in design units.
 */
export function flattenFrameFeet(contours, stem) {
  const paths = pathsOf(contours);
  const groups = classifyFeet(detect(paths, stem), true);
  const result = contours.slice();
  const changed = new Set();
  for (const type of [SHARED, DIVIDED, LEFT, RIGHT, ANGLED, OPEN]) {
    for (const [kind, feet] of groups) {
      if (kind !== type || feet.some(f => f.spine)) continue;
      const ci = feet[0].ci;
      const draft = paths[ci].slice();
      if (!feet.every(f => flatten(draft, f))) continue;
      paths[ci] = draft;
      changed.add(ci);
    }
  }
  for (const ci of changed) result[ci] = fromSegments(paths[ci].filter(Boolean));
  return result;
}
