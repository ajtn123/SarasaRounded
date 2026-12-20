import { Ot } from "ot-builder";

import { samePoint } from "./geometry.mjs";

const { Corner, Lead, Follow } = Ot.Glyph.PointType;
const xy = ({ x, y }) => ({ x, y });
const point = ({ x, y }, kind) => Ot.Glyph.Point.create(x, y, kind);

// Static CFF contours begin on-curve. Make the closing edge visible to corner detection.
export function toSegments(points) {
  if (!points.length) return [];
  if (points[0].kind !== Corner) throw new Error("Expected an on-curve start");
  const first = xy(points[0]);
  let start = first;
  const segments = [];
  for (let i = 1; i < points.length; ) {
    const p = points[i++];
    if (p.kind === Corner) {
      segments.push({ start, end: xy(p) });
    } else {
      if (p.kind !== Lead || points[i]?.kind !== Follow || points[i + 1]?.kind !== Corner) {
        throw new Error(`Invalid cubic at point ${i - 1}`);
      }
      segments.push({ start, c1: xy(p), c2: xy(points[i++]), end: xy(points[i++]) });
    }
    start = segments.at(-1).end;
  }
  if (!segments.length || !samePoint(start, first)) {
    segments.push({ start, end: first, implicit: true });
  }
  return segments;
}

export function fromSegments(segments) {
  if (!segments.length) return [];
  const first = segments[0].start;
  const points = [point(first, Corner)];
  let previous = first;
  for (const s of segments) {
    if (!samePoint(previous, s.start)) throw new Error("Disconnected contour");
    if (s.implicit && (s !== segments.at(-1) || s.c1 || s.c2)) {
      throw new Error("Only the closing line can be implicit");
    }
    if (s.c1 || s.c2) {
      if (!s.c1 || !s.c2) throw new Error("Missing cubic control point");
      points.push(point(s.c1, Lead), point(s.c2, Follow));
    }
    if (!s.implicit) points.push(point(s.end, Corner));
    previous = s.end;
  }
  if (!samePoint(previous, first)) throw new Error("Open contour");
  return points;
}
