import assert from "node:assert/strict";
import fs from "node:fs/promises";

import { readFont } from "../make/helpers/font-io.mjs";
import { toSegments } from "../make/rounding/contours.mjs";
import { findFeet } from "../make/rounding/feet.mjs";
import { segmentPoint } from "../make/rounding/geometry.mjs";

const config = JSON.parse(await fs.readFile("config.json", "utf8"));
const dir = process.argv[5] ?? "build/long-feet/checked";
await fs.mkdir(dir, { recursive: true });
// A nearby stroke can enter the tip window after flattening. For a frame,
// intersect the bottom edge (left to right) with the original tip centre.
// Require the edge to be closer to the old tip than to the baseline.
function bottomAtTip(c, { x, y, depth }, slope) {
  const relativeX = p => p.x - (p.y - 1000 / 3) * slope - x;
  for (const s of toSegments(c)) {
    let a = s.start;
    const steps = s.c1 ? 24 : 1;
    for (let i = 1; i <= steps; i++) {
      const b = i === steps ? s.end : segmentPoint(s, i / steps);
      const u = relativeX(a),
        v = relativeX(b);
      if (u <= 0 && v >= 0 && v > u) {
        const bottom = a.y - (u * (b.y - a.y)) / (v - u);
        if (Math.abs(bottom - y) < depth / 2) return true;
      }
      a = b;
    }
  }
  return false;
}

const near = (a, b, t) => Math.abs(a - b) <= t;
// Check that the rounded outline still reaches the source tip, locally.
// Undo the CJK shear in the italic so both slopes use the same test window.
function present(c, foot, italic) {
  const { x, y, w, baseY } = foot;
  const slope = italic ? Math.tan((9.4 * Math.PI) / 180) : 0;
  if (foot.frame) return bottomAtTip(c, foot, slope);
  const hit = p =>
    p.y < baseY - 0.5 &&
    p.y >= y - 0.35 * w - 1 &&
    near(p.x - (p.y - 1000 / 3) * slope, x, 0.34 * w + 1);
  if (c.some(p => !p.kind && hit(p))) return true;
  for (const s of toSegments(c)) {
    if (Math.min(s.start.y, s.end.y, s.c1?.y ?? Infinity, s.c2?.y ?? Infinity) >= baseY - 0.5)
      continue;
    for (let i = 1; i < 12; i++) if (hit(segmentPoint(s, i / 12))) return true;
  }
  return false;
}

async function sourceRows(region, weight) {
  const font = await readFont(`build/kanji/${region}-${weight}.otf`);
  const order = font.glyphs.decideOrder(),
    codes = new Map();
  for (const [cp, g] of font.cmap.unicode.entries()) {
    if (!codes.has(g)) codes.set(g, []);
    codes.get(g).push(cp);
  }
  const rows = [];
  for (const [gid, g] of order.entries()) {
    const feet = findFeet(g.geometry?.contours ?? [], config.rounding.weights[weight].stem);
    if (feet.length) rows.push({ gid, cp: codes.get(g) ?? [], feet });
  }
  return { region, weight, count: order.length, rows };
}
async function verify(data, style) {
  const file = `${process.argv[4] ?? "build/long-feet/OTF"}/SarasaRoundedMono${data.region}-${style}.otf`;
  const font = await readFont(file);
  const order = font.glyphs.decideOrder(),
    offset = order.length - data.count;
  const italic = style !== data.weight;
  for (const { gid, cp, feet } of data.rows) {
    const g = order.at(gid + offset);
    for (const u of cp) assert.equal(g, font.cmap.unicode.get(u), file);
    for (const f of feet) {
      f[italic ? "italic" : "upright"] = present(g.geometry.contours[f.ci], f, italic);
    }
  }
}
for (const region of process.argv[2] ? [process.argv[2]] : config.subfamilyOrder) {
  for (const weight of process.argv[3]
    ? [process.argv[3]]
    : config.styleOrder.filter(w => config.rounding.weights[w])) {
    const data = await sourceRows(region, weight);
    await verify(data, weight);
    await verify(
      data,
      config.styleOrder.find(s => config.styles[s].uprightStyleMap === weight),
    );
    await fs.writeFile(`${dir}/${region}-${weight}.json`, JSON.stringify(data));
    console.log(region, weight, data.count, data.rows.length);
  }
}
