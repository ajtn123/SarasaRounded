import assert from "node:assert/strict";
import test from "node:test";

import { fromSegments, toSegments } from "../make/rounding/contours.mjs";
import { findFeet, flattenFrameFeet } from "../make/rounding/feet.mjs";

function polygon(coords) {
  const points = coords.map(([x, y]) => ({ x, y }));
  return fromSegments(points.map((start, i) => ({ start, end: points[(i + 1) % points.length] })));
}
const counter = (left, right) =>
  polygon([
    [left, 80],
    [left, 140],
    [right, 140],
    [right, 80],
  ]);
const flatten = (outer, ...holes) => flattenFrameFeet([outer, ...holes], 82)[0];
const box = polygon([
  [0, 220],
  [0, -30],
  [80, -30],
  [80, 0],
  [140, 0],
  [140, -30],
  [220, -30],
  [220, 220],
]);
const hole = counter(80, 140);
test("A narrow frame can be flattened across the contour seam", () => {
  const target = polygon([
    [0, 220],
    [0, 0],
    [220, 0],
    [220, 220],
  ]);
  assert.deepEqual(flatten(box, hole), target);
  const rotated = polygon([
    [80, -30],
    [80, 0],
    [140, 0],
    [140, -30],
    [220, -30],
    [220, 220],
    [0, 220],
    [0, -30],
  ]);
  assert.deepEqual(
    flatten(rotated, hole),
    polygon([
      [0, 0],
      [220, 0],
      [220, 220],
      [0, 220],
    ]),
  );
});
test("Preserve a central stroke that divides the baseline", () => {
  const input = polygon([
    [0, 220],
    [0, -30],
    [80, -30],
    [80, 0],
    [160, 0],
    [160, -160],
    [240, -160],
    [240, 0],
    [320, 0],
    [320, -30],
    [400, -30],
    [400, 220],
  ]);
  const result = flatten(input, counter(80, 160), counter(240, 320));
  assert.deepEqual(
    result,
    polygon([
      [0, 220],
      [0, 0],
      [160, 0],
      [160, -160],
      [240, -160],
      [240, 0],
      [400, 0],
      [400, 220],
    ]),
  );
});
test("Single feet require a matching horizontal rim", () => {
  const target = polygon([
    [0, 220],
    [0, 0],
    [220, 0],
    [220, 220],
  ]);
  for (const outer of [
    polygon([
      [0, 220],
      [0, -30],
      [80, -30],
      [80, 0],
      [220, 0],
      [220, 220],
    ]),
    polygon([
      [0, 220],
      [0, 0],
      [140, 0],
      [140, -30],
      [220, -30],
      [220, 220],
    ]),
  ]) {
    assert.deepEqual(flatten(outer, hole), target);
    assert.equal(flatten(outer), outer);
  }
  assert.equal(flatten(box), box);
});
test("Trim a curved wall and preserve the original curved baseline", () => {
  const edges = toSegments(box);
  edges[0].c1 = { x: 4, y: 120 };
  edges[0].c2 = { x: 3, y: 45 };
  edges[3].c1 = { x: 100, y: 2 };
  edges[3].c2 = { x: 120, y: -2 };
  const output = flatten(fromSegments(edges), hole);
  assert.equal(findFeet([output, hole], 82).length, 0);
  const result = toSegments(output);
  assert.ok(result[0].c1);
  assert.deepEqual(result[2], edges[3]);
});
test("Flatten an open frame from the top or left without closing its opening", () => {
  for (const opening of [
    [
      [140, 220],
      [140, 80],
      [80, 80],
      [80, 220],
    ],
    [
      [0, 220],
      [0, 140],
      [140, 140],
      [140, 80],
      [0, 80],
    ],
  ]) {
    const start = opening.length === 4 ? [0, 220] : [0, 80];
    const tail = opening.length === 4 ? opening : opening.slice(0, -1);
    const frame = depth =>
      polygon([
        start,
        [0, 0],
        ...(depth
          ? [
              [140, 0],
              [140, -depth],
              [220, -depth],
            ]
          : [[220, 0]]),
        [220, 220],
        ...tail,
      ]);
    assert.deepEqual(flatten(frame(30)), frame(0));
    const long = frame(110);
    assert.equal(flatten(long), long);
  }
});
test("A rising open base needs a parallel rim and opposite wall", () => {
  const frame = (leftX, rimY) =>
    polygon([
      [leftX, 500],
      [0, 0],
      [240, 36],
      [240, -10],
      [320, -10],
      [320, 500],
      [240, 500],
      [240, rimY],
      [80, 92],
      [80, 500],
    ]);
  const result = flatten(frame(0, 116));
  assert.deepEqual(
    result,
    polygon([
      [0, 500],
      [0, 0],
      [320, 48],
      [320, 500],
      [240, 500],
      [240, 116],
      [80, 92],
      [80, 500],
    ]),
  );
  for (const other of [frame(0, 92), frame(-200, 116)]) assert.equal(flatten(other), other);
});
test("Long feet scale with the frame height and stroke width", () => {
  const outer = (w, height, depth) =>
    polygon([
      [0, height],
      [0, -depth],
      [w, -depth],
      [w, 0],
      [300, 0],
      [300, height],
    ]);
  const inner = counter(80, 220);
  assert.deepEqual(
    flatten(outer(80, 540, 150), inner),
    polygon([
      [0, 540],
      [0, 0],
      [300, 0],
      [300, 540],
    ]),
  );
  const short = outer(80, 300, 150);
  assert.equal(flatten(short, inner), short);
  const thin = outer(30, 620, 160);
  assert.equal(flatten(thin, counter(30, 270)), thin);
});
test("Trim a tall open frame as a pair even with unequal extensions", () => {
  const frame = polygon([
    [0, 540],
    [0, -110],
    [65, -110],
    [65, 0],
    [270, 0],
    [270, -60],
    [335, -60],
    [335, 540],
    [270, 540],
    [270, 65],
    [65, 65],
    [65, 540],
  ]);
  const result = flatten(frame);
  assert.equal(Math.min(...result.map(p => p.y)), 0);
  assert.equal(result.length, frame.length - 4);
});
test("Protect only opposed spines, preserving the open-frame fix", () => {
  for (const depth of [75, 120]) {
    const comb = polygon([
      [0, 600],
      [0, -depth],
      [70, -depth],
      [70, 0],
      [270, 0],
      [270, 65],
      [70, 65],
      [70, 180],
      [270, 180],
      [270, 245],
      [70, 245],
      [70, 360],
      [270, 360],
      [270, 425],
      [70, 425],
      [70, 600],
    ]);
    const mirror = comb.map(p => ({ ...p, x: -100 - p.x })).reverse();
    assert.equal(findFeet([comb], 82)[0].spine, false);
    // A short open end still flattens. A long stem with repeated arms
    // and no opposite wall is not a supported frame.
    if (depth === 75) assert.ok(flatten(comb).length < comb.length);
    else assert.equal(flatten(comb), comb);
    const pair = [mirror, comb];
    assert.ok(findFeet(pair, 82).every(f => f.spine));
    assert.deepEqual(flattenFrameFeet(pair, 82), pair);
  }
});
