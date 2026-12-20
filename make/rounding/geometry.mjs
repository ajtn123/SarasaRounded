export const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
export const dot = (a, b) => a.x * b.x + a.y * b.y;
export const cross = (a, b) => a.x * b.y - a.y * b.x;
export const norm = p => Math.hypot(p.x, p.y);
export const samePoint = (a, b) => a.x === b.x && a.y === b.y;
export const lerp = (a, b, t) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

export function segmentPoint({ start, end, c1, c2 }, t) {
  if (!c1) return lerp(start, end, t);
  const middle = lerp(c1, c2, t);
  return lerp(lerp(lerp(start, c1, t), middle, t), lerp(middle, lerp(c2, end, t), t), t);
}

export function segmentTangent({ start, end, c1, c2 }, t) {
  if (!c1) return sub(end, start);
  const a = sub(c1, start);
  const b = sub(c2, c1);
  const c = sub(end, c2);
  const d = lerp(lerp(a, b, t), lerp(b, c, t), t);
  return norm(d) * 3 < 1e-9 ? sub(end, start) : { x: 3 * d.x, y: 3 * d.y };
}

// De Casteljau subdivision preserves the untouched part of a curved stroke.
export function split(s, t) {
  const a = lerp(s.start, s.c1, t),
    b = lerp(s.c1, s.c2, t),
    c = lerp(s.c2, s.end, t);
  const d = lerp(a, b, t),
    e = lerp(b, c, t),
    p = lerp(d, e, t);
  return [
    { start: s.start, c1: a, c2: d, end: p },
    { start: p, c1: e, c2: c, end: s.end },
  ];
}

export function trim(s, a, b) {
  if (!s.c1) return { start: segmentPoint(s, a), end: segmentPoint(s, b) };
  const left = b === 1 ? s : split(s, b)[0];
  return a === 0 ? left : split(left, a / b)[1];
}
