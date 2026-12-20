import assert from "node:assert/strict";
import test from "node:test";

import { fromSegments, toSegments } from "../make/rounding/contours.mjs";
import { crossings } from "../make/rounding/crossings.mjs";
import { roundContour } from "../make/rounding/round-contour.mjs";

function round(points, protect) {
  const corners = [];
  const outline = roundContour(points, 52, 21, false, false, protect, 1, c => corners.push(c));
  assert.equal(crossings([outline], 256), 0);
  return { corners, outline };
}

function polygon(...coords) {
  return coords.map(([x, y]) => ({ x, y, kind: 0 }));
}

test("Cuts cross smooth joins including the contour wrap, preserving the target radius", () => {
  const split = polygon([200, 0], [200, 200], [0, 200], [0, 0], [170, 0], [185, 0]);
  for (let i = 0; i < split.length; i++) {
    const { corners, outline } = round(split.slice(i).concat(split.slice(0, i)));
    const tip = corners.find(c => c.point.x === 200 && c.point.y === 0);
    assert.equal(tip.segments, 2);
    assert.equal(tip.actual, 52);
    assert.equal(toSegments(outline).filter(s => s.c1).length, 4);
    assert(outline.some(p => !p.kind && Math.abs(p.x - 148) < 1e-6 && p.y === 0));
  }
});

test("Protected vertices stop the cut, including along straight runs", () => {
  const { outline, corners } = round(
    polygon([0, 0], [170, 0], [200, 0], [200, 200], [0, 200]),
    p => p.x === 170,
  );
  assert(outline.some(p => !p.kind && p.x === 170 && p.y === 0));
  const tip = corners.find(c => c.point.x === 200 && c.point.y === 0);
  assert.equal(tip.segments, 0);
  assert(Math.abs(tip.actual - 30) < 1e-6);
  assert.equal(tip.reason, "space");
});

test("Two opposing cuts reserve the smaller request on a shared edge", () => {
  const { corners } = round(
    polygon([0, 0], [200, 0], [200, 150], [150, 150], [150, 250], [0, 250]),
  );
  const turns = corners.filter(c => c.point.y === 150);
  assert.deepEqual(
    turns.map(c => Math.round(c.actual)),
    [29, 21],
  );
});

test("A tangent circle can extend beyond a short cubic with a repeated control point", () => {
  const a = { x: 602, y: 115 },
    b = { x: 627, y: 453 },
    c = { x: 628, y: 482 },
    d = { x: 436, y: 482 },
    e = { x: 436, y: 115 };
  const points = fromSegments([
    { start: a, c1: { x: 620, y: 141 }, c2: { x: 624, y: 222 }, end: b },
    { start: b, c1: { x: 628, y: 462 }, c2: c, end: c },
    { start: c, end: d },
    { start: d, end: e },
    { start: e, end: a, implicit: true },
  ]);
  const { corners, outline } = round(points);
  const tip = corners.find(hit => hit.point.x === 628);
  assert.equal(tip.actual, 52);
  assert.equal(tip.segments, 1);
  const arc = toSegments(outline).find(s => s.c1 && s.end.y === 482 && s.start.x > 620);
  const dx = arc.c1.x - arc.start.x,
    dy = arc.c1.y - arc.start.y;
  const k = 52 / Math.hypot(dx, dy);
  assert(Math.hypot(arc.start.x - dy * k - arc.end.x, arc.start.y + dx * k - (482 - 52)) < 0.04);
});

test("A reversing stub keeps half its length for the returning stroke", () => {
  const points = polygon([0, 0], [200, 0], [170, 1], [170, 200], [0, 200]);
  const corners = [];
  roundContour(points, 52, 21, false, false, undefined, 1, c => corners.push(c));
  const tip = corners.find(c => c.point.x === 170 && c.point.y === 1);
  assert.equal(tip.actual, tip.previous);
  assert.equal(tip.reason, "space");
});
